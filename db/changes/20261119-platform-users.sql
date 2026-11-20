-- Additive Turso migration: the platform tier that sits above every church
-- tenant. Platform operators are seeded here and are never inserted into a
-- church's people roll, so church directories stay clean.
CREATE TABLE IF NOT EXISTS platform_users (
  id TEXT PRIMARY KEY NOT NULL,
  workos_user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  platform_role TEXT NOT NULL DEFAULT 'moderator',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE UNIQUE INDEX IF NOT EXISTS platform_users_workos_idx ON platform_users(workos_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS platform_users_email_idx ON platform_users(email);

-- Seed the root platform owner.
INSERT INTO platform_users (id, workos_user_id, email, full_name, platform_role, status)
VALUES (
  'plt_01',
  'user_01M7QVR6YJW8GT8CPF054JE6A8',
  'torralba.ronnel@gmail.com',
  'Ronnel Torralba',
  'owner',
  'active'
)
ON CONFLICT(email) DO UPDATE SET
  platform_role = 'owner',
  status = 'active',
  updated_at = current_timestamp;

-- The original grants tables pinned their `action` column to the six CRUD
-- actions with a CHECK constraint, which SQLite cannot alter. Rebuild both
-- tables with the 11 operational actions, copying every existing row across.
CREATE TABLE IF NOT EXISTS role_permissions_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('read','write','delete','approve','export','delegate','create','edit','verify','view-confidential','publish','roster')),
  UNIQUE(church_id,role_id,resource,action)
);
INSERT OR IGNORE INTO role_permissions_v2 (id, church_id, role_id, resource, action)
  SELECT id, church_id, role_id, resource, action FROM role_permissions;
DROP TABLE role_permissions;
ALTER TABLE role_permissions_v2 RENAME TO role_permissions;

CREATE TABLE IF NOT EXISTS user_permission_overrides_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('read','write','delete','approve','export','delegate','create','edit','verify','view-confidential','publish','roster')),
  effect TEXT NOT NULL CHECK(effect IN ('allow','deny')),
  reason TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(church_id,person_id,resource,action)
);
INSERT OR IGNORE INTO user_permission_overrides_v2 (id, church_id, person_id, resource, action, effect, reason, updated_by, updated_at)
  SELECT id, church_id, person_id, resource, action, effect, reason, updated_by, updated_at FROM user_permission_overrides;
DROP TABLE user_permission_overrides;
ALTER TABLE user_permission_overrides_v2 RENAME TO user_permission_overrides;
