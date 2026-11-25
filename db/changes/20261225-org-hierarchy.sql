-- Migration: organizational hierarchy and church relationships (architecture v4).
--
-- Region → District → Church is how churches are *grouped* for administration.
-- Mother church / daughter church, church plant, partner and affiliated links are
-- stored separately, because a mother church may plant a daughter in another
-- district or region, and a relationship must survive a re-grouping.
--
-- Two invariants this file must not break:
--   1. A church is always its own data tenant. Adding a district never moves or
--      copies a single member, gift or event, and dissolving a district clears
--      the link instead of deleting the church.
--   2. A church may exist with no district at all. Every church in the database
--      today has none, so `district_id` is nullable and nothing else changes.
--
-- Safe to re-run: the runner tolerates "already exists" and "duplicate column".

CREATE TABLE IF NOT EXISTS regions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  country_code TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS regions_name_idx ON regions(name);

CREATE INDEX IF NOT EXISTS regions_status_idx ON regions(status);

-- A district is deleted only after its region is gone, never the other way
-- around: RESTRICT stops a region delete while districts still point at it.
CREATE TABLE IF NOT EXISTS districts (
  id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL REFERENCES regions(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS districts_region_name_idx ON districts(region_id, name);

CREATE INDEX IF NOT EXISTS districts_region_status_idx ON districts(region_id, status);

ALTER TABLE churches ADD COLUMN district_id TEXT REFERENCES districts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS churches_district_idx ON churches(district_id);

CREATE TABLE IF NOT EXISTS church_relationships (
  id TEXT PRIMARY KEY,
  parent_church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  child_church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_by TEXT,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS church_relationships_pair_idx ON church_relationships(parent_church_id, child_church_id, relationship_type);

CREATE INDEX IF NOT EXISTS church_relationships_parent_idx ON church_relationships(parent_church_id, status);

CREATE INDEX IF NOT EXISTS church_relationships_child_idx ON church_relationships(child_church_id, status);

-- How far a platform staff member's authority reaches. The platform tier says
-- what they may do; this row says where. Records inside a church stay guarded by
-- that church's own permissions regardless of this scope.
CREATE TABLE IF NOT EXISTS organizational_memberships (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  region_id TEXT REFERENCES regions(id) ON DELETE CASCADE,
  district_id TEXT REFERENCES districts(id) ON DELETE CASCADE,
  church_id TEXT REFERENCES churches(id) ON DELETE CASCADE,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS organizational_memberships_scope_idx ON organizational_memberships(staff_id, level, region_id, district_id, church_id);

CREATE INDEX IF NOT EXISTS organizational_memberships_staff_idx ON organizational_memberships(staff_id, status);
