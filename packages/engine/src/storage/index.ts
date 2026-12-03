import type { SqliteDriver } from "@xueluo/contracts/ports";
import { migration001, storageTables, type StorageTable } from "../../migrations/001-story-storage";
import { migration002 } from "../../migrations/002-content-release";
import { migration003 } from "../../migrations/003-campaign-activity";
import { migration004 } from "../../migrations/004-fate-roll";
import { sourceInventory, storyVersion } from "../retrieval/manifest";
import { parseArchive, type ArchiveData } from "./archive";
import { identifier, object, remapCampaign, type RecordValue } from "./records";
import { StoryTransaction, type Entry } from "./transaction";
import { updateOperationDisplays } from "./legacy-display.js";

export { StoryTransaction } from "./transaction";
export type { ArchiveData, StorageTable };

export class SqliteRepository {
  constructor(private readonly driver: SqliteDriver) {}

  async initialize(): Promise<void> {
    await this.driver.exec("PRAGMA foreign_keys = ON");
    const [pragma] = await this.driver.query<{foreign_keys: number}>("PRAGMA foreign_keys");
    if (pragma?.foreign_keys !== 1) throw new Error("SQLite foreign keys are required");
    // Hash the pinned content manifest, not a reconstructed source ZIP. Source verification
    // independently checks the files' bytes against the per-file hashes in this inventory.
    const manifest = sourceInventory.map(file => [file.path, file.size, file.sha256]);
    const bytes = new TextEncoder().encode(JSON.stringify(manifest));
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
    const contentHash = Array.from(digest, byte => byte.toString(16).padStart(2,"0")).join("");
    await this.driver.transaction(async db => {
      await db.exec("CREATE TABLE IF NOT EXISTS xl_migrations (version INTEGER PRIMARY KEY)");
      const versions = await db.query<{version: number}>("SELECT version FROM xl_migrations ORDER BY version");
      if (versions.length > 4 || versions.some((row, index) => row.version !== index+1)) {
        throw new Error("Unsupported SQLite storage version");
      }
      if (versions.length === 0) {
        for (const sql of migration001) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (1)");
      }
      if (versions.length < 2) {
        await db.exec(migration002);
        await db.run("INSERT INTO xl_story_releases(story_version,content_hash) VALUES (?,?)", [storyVersion,contentHash]);
        await db.run("INSERT INTO xl_migrations(version) VALUES (2)");
      }
      if (versions.length < 3) {
        for (const sql of migration003) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (3)");
      }
      if (versions.length < 4) {
        for (const sql of migration004) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (4)");
      }
      if (await new StoryTransaction(db).contentHash() !== contentHash) throw new Error("Story content version mismatch");
    });
  }

  transaction<T>(fn: (tx: StoryTransaction) => Promise<T>): Promise<T> {
    return this.driver.transaction(db => fn(new StoryTransaction(db)));
  }

  exportData(cid: string): Promise<ArchiveData> {
    return this.transaction(async tx => {
      const campaign = await tx.getCampaign<RecordValue>(cid);
      if (!campaign) throw new Error("Campaign unavailable");
      const tables = {} as Record<StorageTable,Entry[]>;
      for (const table of storageTables) tables[table] = await tx.entries(table, cid);
      // Generation diagnostics stay in the local database, including when an archive is exported.
      tables.attempts = tables.attempts.map(({ id, value }) => {
        const { internal_reason, ...attempt } = object(value);
        return { id, value: attempt };
      });
      const outbox = await tx.eventsAfter(cid, 0);
      const exposures = await tx.exposures(cid);
      tables.operations = updateOperationDisplays(tables.operations, tables, exposures, outbox);
      return {
        schema_version: 1, content_hash: await tx.contentHash(), campaign, tables, outbox, exposures,
      };
    });
  }

  async importData(raw: unknown, newCampaignId: string): Promise<void> {
    const data = parseArchive(raw);
    const oldId = identifier(data.campaign.campaign_id);
    identifier(newCampaignId);
    const remap = (row: unknown) => remapCampaign(row, oldId, newCampaignId);
    // An uncommitted, fresh campaign provides an isolated staging area. Deferred FKs are
    // checked on COMMIT; the driver's rollback must also cover a failed COMMIT.
    await this.transaction(async tx => {
      if (await tx.getCampaign(newCampaignId)) throw new Error("Import destination exists");
      if (await tx.contentHash() !== data.content_hash) throw new Error("Save belongs to different story content");
      await tx.putCampaign(newCampaignId, { ...data.campaign, campaign_id: newCampaignId, updated_at: await tx.activityTime() });
      for (const table of storageTables) {
        for (const row of data.tables[table]) {
          await tx.put(table, newCampaignId, row.id, remap(row.value));
        }
      }
      for (const event of data.outbox) await tx.restoreOutbox(newCampaignId, remap(event));
      for (const exposure of data.exposures) {
        if (!(await tx.recordExposure(newCampaignId, exposure.asset_id, exposure.cue_id))) {
          throw new Error("Conflicting CG exposure records");
        }
      }
    });
  }
}
