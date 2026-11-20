CREATE TABLE IF NOT EXISTS church_auth_sessions (
 id TEXT PRIMARY KEY NOT NULL,
 church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
 person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
 workos_user_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE INDEX IF NOT EXISTS church_auth_sessions_person_idx ON church_auth_sessions(church_id,person_id);
CREATE TABLE IF NOT EXISTS church_auth_throttle (
 id TEXT PRIMARY KEY NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 expires_at INTEGER NOT NULL
);