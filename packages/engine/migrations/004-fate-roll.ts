const roll = "json_extract(NEW.payload,'$.fate.raw_roll')";
const conflicts = `EXISTS (SELECT 1 FROM xl_turns t WHERE t.campaign_id=NEW.campaign_id
  AND json_extract(t.payload,'$.fate.raw_roll') IS NOT NULL
  AND (json_extract(t.payload,'$.fate.raw_roll') IS NOT ${roll}
  OR json_extract(t.payload,'$.fate.source') IS NOT json_extract(NEW.payload,'$.fate.source')))`;

export const migration004 = [
  "CREATE INDEX xl_campaign_fate ON xl_turns(campaign_id,json_extract(payload,'$.fate.raw_roll'))",
  `CREATE TRIGGER xl_fate_result_immutable BEFORE UPDATE ON xl_turns WHEN
     json_extract(OLD.payload,'$.fate.raw_roll') IS NOT NULL AND
     (json_extract(OLD.payload,'$.fate.raw_roll') IS NOT ${roll}
      OR json_extract(OLD.payload,'$.fate.source') IS NOT json_extract(NEW.payload,'$.fate.source')
      OR json_extract(OLD.payload,'$.fate.decision_id') IS NOT json_extract(NEW.payload,'$.fate.decision_id'))
     BEGIN SELECT RAISE(ABORT,'locked fate result is immutable'); END`,
  ...["INSERT","UPDATE"].map(action =>
    `CREATE TRIGGER xl_fate_one_${action.toLowerCase()} BEFORE ${action} ON xl_turns
     WHEN ${roll} IS NOT NULL AND ${conflicts}
     BEGIN SELECT RAISE(ABORT,'conflicting fate result'); END`),
];
