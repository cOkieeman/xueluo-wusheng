// These expressions are selected from the fixed schema below, never from a save file.
export const rowKeys = {
  branches: "branch_id",
  turns: "turn_id",
  decisions: "decision_id",
  jobs: "job_id",
  attempts: "generation_attempt_id",
  candidates: "candidate_id",
  events: "event_id",
  operations: "operation_id",
  reading_cursors: "device_id",
} as const;

export type StorageTable = keyof typeof rowKeys;
export const storageTables = Object.keys(rowKeys) as StorageTable[];

function column(name: string, sqlType = "TEXT", required = false): string {
  return `${name} ${sqlType} GENERATED ALWAYS AS (json_extract(payload, '$.${name}')) VIRTUAL${required ? " NOT NULL" : ""}`;
}

function reference(field: string, table: StorageTable): string {
  return `FOREIGN KEY (campaign_id,${field}) REFERENCES xl_${table}(campaign_id,id) DEFERRABLE INITIALLY DEFERRED`;
}

const relations: Record<StorageTable, string[]> = {
  branches: [
    column("parent_branch_id"), column("head_turn_id"), column("fork_turn_id"), column("pending_turn_id"),
    column("state_version", "INTEGER", true),
    "CHECK (typeof(state_version) = 'integer' AND state_version >= 0)",
    reference("parent_branch_id", "branches"), reference("head_turn_id", "turns"), reference("fork_turn_id", "turns"),
    reference("pending_turn_id", "turns"),
  ],
  turns: [
    column("branch_id", "TEXT", true), column("decision_id"), column("preview_id"), column("adopted_id"),
    reference("branch_id", "branches"), reference("decision_id", "decisions"),
    reference("preview_id", "candidates"), reference("adopted_id", "candidates"),
  ],
  decisions: [
    column("branch_id", "TEXT", true), column("turn_id", "TEXT", true), column("raw_roll", "INTEGER"),
    "CHECK (raw_roll IS NULL OR (typeof(raw_roll) = 'integer' AND raw_roll BETWEEN 1 AND 20))",
    reference("branch_id", "branches"), reference("turn_id", "turns"),
  ],
  jobs: [
    column("branch_id", "TEXT", true), column("turn_id", "TEXT", true), column("attempt_id"),
    reference("branch_id", "branches"), reference("turn_id", "turns"), reference("attempt_id", "attempts"),
  ],
  attempts: [
    column("job_id", "TEXT", true), column("turn_id", "TEXT", true),
    reference("job_id", "jobs"), reference("turn_id", "turns"),
  ],
  candidates: [
    column("turn_id", "TEXT", true), column("branch_id", "TEXT", true),
    reference("turn_id", "turns"), reference("branch_id", "branches"),
  ],
  events: [
    column("branch_id", "TEXT", true), column("turn_id", "TEXT", true), column("candidate_id"),
    reference("branch_id", "branches"), reference("turn_id", "turns"), reference("candidate_id", "candidates"),
  ],
  operations: [],
  reading_cursors: [
    column("branch_id", "TEXT", true), column("device_id", "TEXT", true),
    "UNIQUE(campaign_id,device_id,branch_id)", reference("branch_id", "branches"),
  ],
};

function storyTable(table: StorageTable): string {
  const idCheck = table === "reading_cursors"
    ? "CHECK (json_type(payload, '$.device_id') IS 'text')"
    : `CHECK (json_extract(payload,'$.${rowKeys[table]}') IS id)`;
  return `CREATE TABLE xl_${table} (
    campaign_id TEXT NOT NULL REFERENCES xl_campaigns(id) DEFERRABLE INITIALLY DEFERRED,
    id TEXT NOT NULL CHECK(length(id)>0), payload TEXT NOT NULL,
    ${[...relations[table], "PRIMARY KEY(campaign_id,id)",
      "CHECK (json_valid(payload) AND json_extract(payload,'$.campaign_id') IS campaign_id)", idCheck].join(",\n    ")}
  )`;
}

export const migration001 = [
  `CREATE TABLE xl_campaigns (
    id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
    ${column("active_branch_id", "TEXT", true)}, ${column("session_revision", "INTEGER", true)},
    CHECK(json_extract(payload,'$.campaign_id') IS id AND json_extract(payload,'$.story_version') IS 'v19.0'),
    CHECK(typeof(session_revision)='integer' AND session_revision>=0),
    FOREIGN KEY(id,active_branch_id) REFERENCES xl_branches(campaign_id,id) DEFERRABLE INITIALLY DEFERRED
  )`,
  ...storageTables.map(storyTable),
  `CREATE TRIGGER xl_campaign_revision BEFORE UPDATE ON xl_campaigns
    WHEN NEW.session_revision < OLD.session_revision OR
      (NEW.active_branch_id IS NOT OLD.active_branch_id AND NEW.session_revision <= OLD.session_revision)
    BEGIN SELECT RAISE(ABORT,'stale campaign revision'); END`,
  `CREATE TRIGGER xl_branch_version BEFORE UPDATE ON xl_branches
    WHEN NEW.state_version < OLD.state_version
    BEGIN SELECT RAISE(ABORT,'stale branch version'); END`,
  `CREATE TRIGGER xl_operation_identity BEFORE UPDATE ON xl_operations
    WHEN json_extract(OLD.payload,'$.fingerprint') IS NOT json_extract(NEW.payload,'$.fingerprint')
    BEGIN SELECT RAISE(ABORT,'operation payload mismatch'); END`,
  `CREATE TRIGGER xl_locked_roll BEFORE UPDATE ON xl_decisions
    WHEN OLD.raw_roll IS NOT NULL AND (
      NEW.raw_roll IS NOT OLD.raw_roll OR
      json_extract(OLD.payload,'$.roll_source') IS NOT json_extract(NEW.payload,'$.roll_source') OR
      json_extract(OLD.payload,'$.difficulty_dc') IS NOT json_extract(NEW.payload,'$.difficulty_dc') OR
      json_extract(OLD.payload,'$.bonus') IS NOT json_extract(NEW.payload,'$.bonus') OR
      json_extract(OLD.payload,'$.rule_ref') IS NOT json_extract(NEW.payload,'$.rule_ref') OR
      json_extract(OLD.payload,'$.total') IS NOT json_extract(NEW.payload,'$.total') OR
      json_extract(OLD.payload,'$.succeeded') IS NOT json_extract(NEW.payload,'$.succeeded'))
    BEGIN SELECT RAISE(ABORT,'locked decision is immutable'); END`,
  `CREATE TABLE xl_outbox (
    campaign_id TEXT NOT NULL REFERENCES xl_campaigns(id) DEFERRABLE INITIALLY DEFERRED,
    cursor INTEGER NOT NULL CHECK(cursor>0), payload TEXT NOT NULL CHECK(json_valid(payload)),
    ${column("branch_id", "TEXT", true)}, ${column("turn_id")},
    PRIMARY KEY(campaign_id,cursor), ${reference("branch_id", "branches")}, ${reference("turn_id", "turns")}
  )`,
  `CREATE TABLE xl_exposures (
    campaign_id TEXT NOT NULL REFERENCES xl_campaigns(id) DEFERRABLE INITIALLY DEFERRED,
    asset_id TEXT NOT NULL, cue_id TEXT NOT NULL, PRIMARY KEY(campaign_id,asset_id), UNIQUE(campaign_id,cue_id)
  )`,
  "CREATE TABLE xl_settings (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)))",
];
