-- CCOS: granular permissions an administrator creates for their own church.
-- The id is `custom.<slug>` and grants/overrides on it behave like built-ins.
CREATE TABLE IF NOT EXISTS custom_permissions (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_permissions_scope_idx ON custom_permissions (church_id, name);
