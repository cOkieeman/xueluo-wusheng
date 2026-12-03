import { describe, expect, it } from "vitest";
import { createGameRuntime } from "@xueluo/engine";
import { STORY_VERSION, SaveArchiveBundleSchema } from "@xueluo/contracts";
import { migration001 } from "../../packages/engine/migrations/001-story-storage.js";
import { migration002 } from "../../packages/engine/migrations/002-content-release.js";
import { migration003 } from "../../packages/engine/migrations/003-campaign-activity.js";
import { migration004 } from "../../packages/engine/migrations/004-fate-roll.js";
import { legacyStoryReleases } from "../../packages/engine/src/retrieval/manifest.js";
import { SqliteRepository } from "../../packages/engine/src/storage/index.js";
import { sha256 } from "../../packages/engine/src/runtime/save-archive.js";
import { command, memorySecrets, offlineHttp, storySource } from "../support/game.js";
import { createSqliteSandbox } from "../support/sqlite-sandbox.js";

const encoder = new TextEncoder();

async function sealLegacyV19Archive(rawPayload: unknown, passphrase: string) {
  const plain = encoder.encode(JSON.stringify(rawPayload));
  const header = crypto.getRandomValues(new Uint8Array(29));
  header[0] = 1;
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: header.slice(1, 17), iterations: 310_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: header.slice(17), additionalData: encoder.encode("xueluo/full-save/v1/v19.0") },
    key,
    plain,
  ));
  const packet = new Uint8Array(header.length + cipher.length);
  packet.set(header);
  packet.set(cipher, header.length);
  let binary = "";
  for (let i = 0; i < packet.length; i += 8192) {
    binary += String.fromCharCode(...packet.subarray(i, i + 8192));
  }
  return SaveArchiveBundleSchema.parse({
    format_version: 1,
    story_version: "v19.0",
    checksum: await sha256(packet),
    payload: btoa(binary),
  });
}

describe("v19.0 to v20.0 SQLite migration and archive compatibility", () => {
  it("migrates an existing v19.0 SQLite database (schema v4) cleanly to v20.0 with intact FKs, operations, and CG exposures", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      // Seed a genuine v20.0 campaign first, then downgrade the on-disk SQLite file back to an authentic v19.0 v4 DB.
      const setupDriver = sandbox.open();
      const secrets = memorySecrets();
      const setupRuntime = await createGameRuntime({ sqlite: setupDriver, http: offlineHttp, secrets, storySource });
      const created = await setupRuntime.createCampaign({ title: "旧版手卷" });
      const skipCmd = command(created, { command_type: "skip_intro", payload: {} });
      const skipped = await setupRuntime.submitCommand(created.campaign_id, skipCmd);
      expect(skipped.ok).toBe(true);
      await setupDriver.run(
        "INSERT INTO xl_exposures(campaign_id, asset_id, cue_id) VALUES (?,?,?)",
        [created.campaign_id, "cg_01", "legacy_cue_1"],
      );
      const snapshotExport = await new SqliteRepository(setupDriver).exportData(created.campaign_id);
      await setupDriver.close();

      // Now create a second sandbox populated strictly with schema v1..v4 (v19.0 CHECK constraint + v19.0 release hash).
      const legacyBox = await createSqliteSandbox();
      try {
        const legacyDriver = legacyBox.open();
        await legacyDriver.transaction(async (db) => {
          await db.exec("CREATE TABLE IF NOT EXISTS xl_migrations (version INTEGER PRIMARY KEY)");
          for (const sql of migration001) await db.exec(sql);
          await db.run("INSERT INTO xl_migrations(version) VALUES (1)");
          await db.exec(migration002);
          await db.run("INSERT INTO xl_story_releases(story_version,content_hash) VALUES (?,?)",
            ["v19.0", legacyStoryReleases["v19.0"]]);
          await db.run("INSERT INTO xl_migrations(version) VALUES (2)");
          for (const sql of migration003) await db.exec(sql);
          await db.run("INSERT INTO xl_migrations(version) VALUES (3)");
          for (const sql of migration004) await db.exec(sql);
          await db.run("INSERT INTO xl_migrations(version) VALUES (4)");

          const legacyCampaign = { ...snapshotExport.campaign, story_version: "v19.0" };
          await db.run("INSERT INTO xl_campaigns(id,payload) VALUES (?,?)",
            [created.campaign_id, JSON.stringify(legacyCampaign)]);
          for (const [table, rows] of Object.entries(snapshotExport.tables)) {
            for (const row of rows) {
              let val = row.value;
              if (table === "operations") {
                const op = val as Record<string, unknown>;
                const res = op.result as Record<string, unknown>;
                if (res.ok === true) {
                  const snap = res.snapshot as Record<string, unknown>;
                  val = { ...op, result: { ...res, snapshot: { ...snap, story_version: "v19.0" } } };
                }
              }
              await db.run(`INSERT INTO xl_${table}(campaign_id,id,payload) VALUES (?,?,?)`,
                [created.campaign_id, row.id, JSON.stringify(val)]);
            }
          }
          for (const ev of snapshotExport.outbox) {
            await db.run("INSERT INTO xl_outbox(campaign_id,cursor,payload) VALUES (?,?,?)",
              [created.campaign_id, ev.cursor, JSON.stringify(ev)]);
          }
          for (const exp of snapshotExport.exposures) {
            await db.run("INSERT INTO xl_exposures(campaign_id,asset_id,cue_id) VALUES (?,?,?)",
              [created.campaign_id, exp.asset_id, exp.cue_id]);
          }
        });
        await legacyDriver.close();

        // Reopen with v20.0 runtime -> migration005 must run automatically and seamlessly.
        const upgradedDriver = legacyBox.open();
        const upgradedRuntime = await createGameRuntime({
          sqlite: upgradedDriver, http: offlineHttp, secrets, storySource,
        });
        const [fk] = await upgradedDriver.query<{ foreign_keys: number }>("PRAGMA foreign_keys");
        expect(fk?.foreign_keys).toBe(1);

        const campaigns = await upgradedRuntime.listCampaigns();
        expect(campaigns).toHaveLength(1);
        expect(campaigns[0]).toMatchObject({
          campaign_id: created.campaign_id,
          title: "旧版手卷",
          story_version: STORY_VERSION,
        });

        const state = await upgradedRuntime.getPlayerState(created.campaign_id);
        expect(state.story_version).toBe("v20.0");
        expect(state.intro_pending).toBe(false);
        expect(state.seen_cg_asset_ids).toEqual(["cg_01"]);

        // Replaying the idempotent command from before upgrade still returns a valid v20.0 snapshot.
        const replayed = await upgradedRuntime.submitCommand(created.campaign_id, skipCmd);
        expect(replayed).toMatchObject({ ok: true, snapshot: { story_version: "v20.0" } });

        // Creating a brand-new v20.0 campaign and renaming existing campaign both obey triggers/FKs.
        const fresh = await upgradedRuntime.createCampaign({ title: "新开手卷" });
        expect(fresh.story_version).toBe("v20.0");
        await expect(upgradedRuntime.renameCampaign(created.campaign_id, "续写手卷")).resolves.toMatchObject({
          title: "续写手卷",
          story_version: "v20.0",
        });
      } finally {
        await legacyBox.dispose();
      }
    } finally {
      await sandbox.dispose();
    }
  });

  it("refuses to migrate a v19.0 database whose release hash does not match the verified v19.0 manifest", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      const driver = sandbox.open();
      await driver.transaction(async (db) => {
        await db.exec("CREATE TABLE IF NOT EXISTS xl_migrations (version INTEGER PRIMARY KEY)");
        for (const sql of migration001) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (1)");
        await db.exec(migration002);
        await db.run("INSERT INTO xl_story_releases(story_version,content_hash) VALUES (?,?)",
          ["v19.0", "f".repeat(64)]);
        await db.run("INSERT INTO xl_migrations(version) VALUES (2)");
        for (const sql of migration003) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (3)");
        for (const sql of migration004) await db.exec(sql);
        await db.run("INSERT INTO xl_migrations(version) VALUES (4)");
      });
      await expect(new SqliteRepository(driver).initialize()).rejects.toThrow("Story content version mismatch");
      const [fk] = await driver.query<{ foreign_keys: number }>("PRAGMA foreign_keys");
      expect(fk?.foreign_keys).toBe(1);
    } finally {
      await sandbox.dispose();
    }
  });

  it("imports genuine legacy v19.0 encrypted save archives while rejecting forged v19.0 hashes", async () => {
    const sandbox = await createSqliteSandbox();
    try {
      const driver = sandbox.open();
      const secrets = memorySecrets();
      const runtime = await createGameRuntime({ sqlite: driver, http: offlineHttp, secrets, storySource });
      const created = await runtime.createCampaign({ title: "旧档导入测试" });
      const skipCmd = command(created, { command_type: "skip_intro", payload: {} });
      await runtime.submitCommand(created.campaign_id, skipCmd);

      const exported = await new SqliteRepository(driver).exportData(created.campaign_id);
      const legacyPlain = {
        ...exported,
        content_hash: legacyStoryReleases["v19.0"],
        campaign: { ...exported.campaign, story_version: "v19.0" },
        tables: {
          ...exported.tables,
          operations: exported.tables.operations.map((entry) => {
            const op = entry.value as Record<string, unknown>;
            const res = op.result as Record<string, unknown>;
            if (res.ok !== true) return entry;
            const snap = res.snapshot as Record<string, unknown>;
            return { ...entry, value: { ...op, result: { ...res, snapshot: { ...snap, story_version: "v19.0" } } } };
          }),
        },
      };

      const passphrase = "v19-to-v20-passphrase";
      const validLegacyBundle = await sealLegacyV19Archive(legacyPlain, passphrase);
      const report = await runtime.importSaveArchive(validLegacyBundle, { passphrase });
      expect(report.ok).toBe(true);
      if (report.ok) {
        const importedState = await runtime.getPlayerState(report.campaign_id);
        expect(importedState.story_version).toBe("v20.0");
        expect(importedState.title).toBe("旧档导入测试");
        expect(importedState.intro_pending).toBe(false);
      }

      const forgedLegacyBundle = await sealLegacyV19Archive(
        { ...legacyPlain, content_hash: "0".repeat(64) },
        passphrase,
      );
      const rejected = await runtime.importSaveArchive(forgedLegacyBundle, { passphrase });
      expect(rejected).toMatchObject({ ok: false, error: { code: "INVALID_ARCHIVE" } });
    } finally {
      await sandbox.dispose();
    }
  });
});
