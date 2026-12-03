import { describe, expect, it } from "vitest";

import { createSqliteSandbox } from "../support/sqlite-sandbox.js";

describe("SQLite fault injection", () => {
  it("rolls back all earlier writes when a transaction fails before COMMIT", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      const driver = sandbox.open();
      await driver.exec("CREATE TABLE test_writes (id INTEGER PRIMARY KEY)");
      await driver.run("INSERT INTO test_writes VALUES (?)", [1]);

      driver.setFaultHook(({ operation, phase }) => {
        if (operation === "commit" && phase === "before") {
          throw new Error("injected before commit");
        }
      });

      await expect(driver.transaction(async (tx) => {
        await tx.run("INSERT INTO test_writes VALUES (?)", [2]);
        await tx.run("INSERT INTO test_writes VALUES (?)", [3]);
      })).rejects.toThrow("injected before commit");

      await driver.close();
      const reopened = sandbox.open();
      expect(await reopened.query("SELECT id FROM test_writes ORDER BY id")).toEqual([{ id: 1 }]);
    } finally {
      await sandbox.dispose();
    }
  });

  it("persists a transaction when delivery fails after COMMIT", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      const driver = sandbox.open();
      await driver.exec("CREATE TABLE test_writes (id INTEGER PRIMARY KEY)");
      driver.setFaultHook(({ operation, phase }) => {
        if (operation === "commit" && phase === "after") {
          throw new Error("injected after commit");
        }
      });

      await expect(driver.transaction(async (tx) => {
        await tx.run("INSERT INTO test_writes VALUES (?)", [1]);
      })).rejects.toThrow("injected after commit");

      await driver.close();
      const reopened = sandbox.open();
      expect(await reopened.query("SELECT id FROM test_writes")).toEqual([{ id: 1 }]);
    } finally {
      await sandbox.dispose();
    }
  });

  it("serializes SQLite read-modify-write transactions across connections", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      const first = sandbox.open();
      const second = sandbox.open();
      await first.exec("CREATE TABLE counter (value INTEGER NOT NULL); INSERT INTO counter VALUES (0)");
      for (let iteration = 0; iteration < 3; iteration += 1) {
        await Promise.all([first, second].map((driver) =>
          driver.transaction(async (tx) => {
            const rows = await tx.query<{ value: number }>("SELECT value FROM counter");
            await tx.run("UPDATE counter SET value = ?", [rows[0]!.value + 1]);
          }),
        ));
      }
      expect(await second.query("SELECT value FROM counter")).toEqual([{ value: 6 }]);
    } finally {
      await sandbox.dispose();
    }
  });
});
