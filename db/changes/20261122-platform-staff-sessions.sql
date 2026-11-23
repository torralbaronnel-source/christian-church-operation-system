-- Separate platform sessions never depend on a church tenant's existence.
CREATE TABLE IF NOT EXISTS platform_auth_sessions (
 id TEXT PRIMARY KEY,
 staff_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
 workos_user_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE INDEX IF NOT EXISTS platform_auth_sessions_staff_idx ON platform_auth_sessions(staff_id);
