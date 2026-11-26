-- Migration: organizations and their governance profile (governance architecture, phase 1).
--
-- An organization is the *ownership* boundary a mother church governs. Regions,
-- districts and churches keep grouping churches for administration; an
-- organization says whose records those churches are and which governance model
-- their parent may apply.
--
-- Two invariants this file must not break:
--   1. A church stays its own data tenant. Linking a church to an organization
--      writes one column and moves no member, gift or event; clearing that link
--      leaves the church standing on its own.
--   2. A church with no organization is normal. Every church in the database
--      today has none, so `organization_id` is nullable and nothing else changes.
--
-- Safe to re-run: the runner tolerates "already exists" and "duplicate column".

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY, -- org_<uuid>
  name TEXT NOT NULL,
  slug TEXT NOT NULL, -- permanent address, like a church slug
  -- centralized | federated | independent | hybrid
  governance TEXT NOT NULL DEFAULT 'centralized',
  -- The mother church / headquarters of this organization, when it has one.
  headquarters_church_id TEXT REFERENCES churches(id) ON DELETE SET NULL,
  description TEXT,
  country_code TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS organizations_name_idx ON organizations(name);

CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_idx ON organizations(slug);

CREATE INDEX IF NOT EXISTS organizations_governance_idx ON organizations(governance);

CREATE INDEX IF NOT EXISTS organizations_status_idx ON organizations(status);

-- ON DELETE SET NULL is deliberate: dissolving an organization detaches its
-- churches, it never takes them down with it.
ALTER TABLE churches ADD COLUMN organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS churches_organization_idx ON churches(organization_id);
