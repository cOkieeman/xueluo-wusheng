import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type { SqliteDriver, SqliteTx } from "@xueluo/contracts/ports";

type StatementOperation = "exec" | "run" | "query";

export interface SqliteFaultPoint {
  operation: StatementOperation | "commit";
  phase: "before" | "after";
  sql?: string;
  inTransaction: boolean;
}

type FaultHook = (point: SqliteFaultPoint) => void;

const databaseTails = new Map<string, Promise<void>>();

async function serialize<T>(path: string, operation: () => Promise<T>): Promise<T> {
  const previous = databaseTails.get(path) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolveRelease) => {
    release = resolveRelease;
  });
  databaseTails.set(path, current);

  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (databaseTails.get(path) === current) {
      databaseTails.delete(path);
    }
  }
}

function sqlParameters(params: unknown[] = []): SQLInputValue[] {
  return params.map((value) => {
    if (
      value === null ||
      typeof value === "number" ||
      typeof value === "string" ||
      typeof value === "bigint" ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    throw new TypeError("Unsupported parameter for the SQLite test driver");
  });
}

export class RealSqliteDriver implements SqliteDriver {
  readonly path: string;
  private readonly database: DatabaseSync;
  private closed = false;
  private fault?: FaultHook;

  constructor(path: string) {
    this.path = resolve(path);
    this.database = new DatabaseSync(this.path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  }

  setFaultHook(hook?: FaultHook): void {
    this.fault = hook;
  }

  async close(): Promise<void> {
    await serialize(this.path, async () => {
      if (!this.closed) {
        this.database.close();
        this.closed = true;
      }
    });
  }

  async exec(sql: string): Promise<void> {
    await serialize(this.path, () => this.connection(false).exec(sql));
  }

  async run(
    sql: string,
    params?: unknown[],
  ): Promise<{ changes: number; lastInsertRowid?: number | string }> {
    return serialize(this.path, () => this.connection(false).run(sql, params));
  }

  async query<T>(sql: string, params?: unknown[]): Promise<T[]> {
    return serialize(this.path, () => this.connection(false).query<T>(sql, params));
  }

  async transaction<T>(work: (tx: SqliteTx) => Promise<T>): Promise<T> {
    return serialize(this.path, async () => {
      this.database.exec("BEGIN IMMEDIATE");
      let committed = false;
      try {
        const result = await work(this.connection(true));
        this.fault?.({ operation: "commit", phase: "before", inTransaction: true });
        this.database.exec("COMMIT");
        committed = true;
        this.fault?.({ operation: "commit", phase: "after", inTransaction: true });
        return result;
      } finally {
        if (!committed) {
          this.database.exec("ROLLBACK");
        }
      }
    });
  }

  private connection(inTransaction: boolean): SqliteTx {
    const statement = <T>(operation: StatementOperation, sql: string, perform: () => T): T => {
      this.fault?.({ operation, phase: "before", sql, inTransaction });
      const result = perform();
      this.fault?.({ operation, phase: "after", sql, inTransaction });
      return result;
    };
    return {
      exec: async (sql) =>
        statement("exec", sql, () => this.database.exec(sql)),
      run: async (sql, params) =>
        statement("run", sql, () => {
          const result = this.database.prepare(sql).run(...sqlParameters(params));
          return {
            changes: Number(result.changes),
            lastInsertRowid:
              typeof result.lastInsertRowid === "bigint"
                ? result.lastInsertRowid.toString()
                : result.lastInsertRowid,
          };
        }),
      query: async <T>(sql: string, params?: unknown[]) =>
        statement("query", sql, () => this.database.prepare(sql).all(...sqlParameters(params)) as T[]),
    };
  }
}
