-- Migration: organizational policies and their version history (governance
-- architecture, phase 6).
--
-- One row per rule. `church_id` empty means the row is the organization's own
-- rule for every unit beneath it; a row with `church_id` set is that unit's
-- choice. The resolution of the two lives in `organization-directory.ts`
-- (`resolvePolicy`) and is never stored, so a governance change cannot leave a
-- stale answer behind.
--
-- Two invariants this file must not break:
--   1. Nothing here changes what a church can do today. The tables start empty,
--      and an unset policy resolves to "neither side has set a rule".
--   2. A policy change is never silent: every write also lands in
--      `policy_versions`, so the history of who changed what survives.
--
-- Safe to re-run: the runner tolerates "already exists" and "duplicate column".

CREATE TABLE IF NOT EXISTS organizational_policies (
  id TEXT PRIMARY KEY, -- pol_<uuid>
  -- The owning organization. A church policy is only meaningful inside one.
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  -- Empty = the organization's own rule. Set = the unit's own choice.
  church_id TEXT REFERENCES churches(id) ON DELETE CASCADE,
  -- member_registry | member_registration | member_transfers | attendance |
  -- events | finance | leadership
  policy_key TEXT NOT NULL,
  -- inherited | customized | restricted
  state TEXT NOT NULL DEFAULT 'inherited',
  -- Who last set this, kept as text so a removed staff identity still reads.
  decided_by TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- One live rule per organization, and one per unit. Partial indexes because
-- SQLite treats every NULL as distinct, so a plain unique index would let the
-- same organization rule be written twice.
CREATE UNIQUE INDEX IF NOT EXISTS organizational_policies_org_idx
  ON organizational_policies(organization_id, policy_key)
  WHERE church_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS organizational_policies_church_idx
  ON organizational_policies(church_id, policy_key)
  WHERE church_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS organizational_policies_key_idx
  ON organizational_policies(organization_id, policy_key, state);

CREATE TABLE IF NOT EXISTS policy_versions (
  id TEXT PRIMARY KEY, -- pvr_<uuid>
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  church_id TEXT REFERENCES churches(id) ON DELETE CASCADE,
  policy_key TEXT NOT NULL,
  -- Empty means there was no rule before: the first change from nothing.
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS policy_versions_org_idx
  ON policy_versions(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS policy_versions_church_idx
  ON policy_versions(church_id, created_at DESC);
