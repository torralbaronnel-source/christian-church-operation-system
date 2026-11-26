-- Migration: central membership registry (governance architecture, phase 4).
--
-- A person is one record, not one record per church. `church_members` keeps the
-- central identity and the church the person was registered at; this table adds
-- the *affiliations* -- other churches in the same organization the person also
-- belongs to, each with its own role.
--
-- Two invariants this file must not break:
--   1. No member row is duplicated, moved or renumbered by an affiliation. The
--      existing `church_members` row stays exactly where it is.
--   2. A church with no affiliations behaves precisely as it does today: the
--      table starts empty and every existing read is unaffected.
--
-- Safe to re-run: the runner tolerates "already exists" and "duplicate column".

CREATE TABLE IF NOT EXISTS member_affiliations (
  id TEXT PRIMARY KEY, -- aff_<uuid>
  member_id TEXT NOT NULL REFERENCES church_members(id) ON DELETE CASCADE,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  -- primary | participating. 'primary' marks the church the person is counted
  -- at for that church's own numbers; 'participating' is a secondary tie.
  role TEXT NOT NULL DEFAULT 'participating',
  status TEXT NOT NULL DEFAULT 'active', -- active | ended
  started_on TEXT,
  ended_on TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- One live tie per member per church per kind: re-affiliating the same pair is
-- what the duplicate rule refuses, so the database enforces it too.
CREATE UNIQUE INDEX IF NOT EXISTS member_affiliations_unique_idx
  ON member_affiliations(member_id, church_id, role);

CREATE INDEX IF NOT EXISTS member_affiliations_church_idx
  ON member_affiliations(church_id, status);

CREATE INDEX IF NOT EXISTS member_affiliations_member_idx
  ON member_affiliations(member_id, status);
