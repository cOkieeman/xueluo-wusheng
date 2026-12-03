/** Migration 1 supported only the frozen v19.0 story. Bind that release to its
 * ordered file inventory when upgrading the local database. */
export const migration002 = `CREATE TABLE xl_story_releases (
  story_version TEXT PRIMARY KEY NOT NULL,
  content_hash TEXT NOT NULL CHECK(length(content_hash)=64)
)`;
