-- Platform Owner sign-in records have no tenant person row, so a session's
-- person_id can name a platform_users id (plt_...). Widening the column's
-- foreign key means rebuilding the table; SQLite cannot drop a key in place.
ALTER TABLE church_auth_sessions RENAME TO church_auth_sessions_old;
CREATE TABLE church_auth_sessions (
 id TEXT PRIMARY KEY NOT NULL,
 church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
 person_id TEXT NOT NULL,
 workos_user_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 is_platform INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT (current_timestamp)
);
INSERT INTO church_auth_sessions (id,church_id,person_id,workos_user_id,expires_at,is_platform,created_at)
 SELECT id,church_id,person_id,workos_user_id,expires_at,0,created_at FROM church_auth_sessions_old;
DROP TABLE church_auth_sessions_old;
CREATE INDEX IF NOT EXISTS church_auth_sessions_person_idx ON church_auth_sessions(church_id,person_id);
