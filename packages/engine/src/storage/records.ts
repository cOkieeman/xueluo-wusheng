import { rowKeys, type StorageTable } from "../../migrations/001-story-storage";
import { storyVersion } from "../retrieval/manifest";

export type RecordValue = Record<string, unknown>;

export function object(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a stored object");
  return value as RecordValue;
}

export function identifier(value: unknown): string {
  if (typeof value !== "string" || !value.length || value.length > 1024 || /[\x00-\x1f]/.test(value)) {
    throw new Error("Invalid storage identifier");
  }
  return value;
}

function checkKey(key: string): void {
  if (["__proto__", "constructor", "prototype"].includes(key) ||
      /^(apikey|authorization|accesstoken|refreshtoken|privatekey|secretkey|password|passphrase)$/i.test(key.replace(/[-_]/g, ""))) {
    throw new Error("Unexpected credential or reserved property in stored data");
  }
}

export function encode(value: unknown): string {
  const text = JSON.stringify(value, (key, item: unknown) => {
    checkKey(key);
    if (typeof item === "number" && !Number.isFinite(item)) throw new Error("Non-finite stored number");
    return item;
  });
  if (text === undefined) throw new Error("Expected serializable storage data");
  return text;
}

export function requireTable(name: StorageTable): void {
  if (!Object.hasOwn(rowKeys, name)) throw new Error("Unknown story table");
}

export function validateCampaign(value: unknown, cid: string): void {
  const row = object(value);
  if (row.campaign_id !== cid || row.story_version !== storyVersion || typeof row.title !== "string" ||
      !Number.isSafeInteger(row.session_revision) || Number(row.session_revision) < 0) {
    throw new Error("Invalid campaign header or story version");
  }
  identifier(cid);
  identifier(row.active_branch_id);
}

export function validateRow(table: StorageTable, value: unknown, cid: string, id: string): void {
  requireTable(table);
  const row = object(value);
  identifier(id);
  if (row.campaign_id !== cid || (table !== "reading_cursors" && row[rowKeys[table]] !== id)) {
    throw new Error("Story row identity mismatch");
  }
  identifier(row[rowKeys[table]]);
  if (table === "reading_cursors" && id !== JSON.stringify([row.device_id, row.branch_id])) {
    throw new Error("Reading cursor key does not match device and branch");
  }
  if (table === "branches") {
    if (!Number.isSafeInteger(row.state_version) || Number(row.state_version)<0 || !Array.isArray(row.history)) {
      throw new Error("Invalid branch snapshot");
    }
    object(row.state);
    row.history.forEach(identifier);
  }
}

// Rewrite only protocol identity fields. Even text exactly matching the old ID is player prose.
export function remapCampaign(value: unknown, oldId: string, newId: string): unknown {
  if (Array.isArray(value)) return value.map(item => remapCampaign(item, oldId, newId));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      checkKey(key);
      return [key, key === "campaign_id" && item === oldId ? newId : remapCampaign(item, oldId, newId)];
    }));
  }
  return value;
}
