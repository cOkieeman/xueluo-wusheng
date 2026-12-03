// Storage 001/002 recorded game versions, but no wall-clock activity timestamps.
export const unknownActivityTime = "1970-01-01T00:00:00.000Z";

export const migration003 = [
  `UPDATE xl_campaigns SET payload=json_set(payload,'$.updated_at','${unknownActivityTime}')
   WHERE json_type(payload,'$.updated_at') IS NULL`,
  `CREATE INDEX xl_latest_campaign ON xl_campaigns(json_extract(payload,'$.updated_at') DESC)`,
];
