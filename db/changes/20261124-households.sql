-- CCOS: family / household units (Roadmap v2.8, Phase 1).
--
-- A household is one family under one church: a head, a spouse, children and
-- relatives. It exists so a family can be seen as a single object instead of a
-- free-text field repeated on every member row.
--
-- Rules kept here and in the schema:
--   1. every household carries church_id, so no query can cross tenants;
--   2. the head points at church_members (the table that actually holds a
--      church's people), never at another church's member — the server helper
--      checks the two church ids match on every write;
--   3. deleting a household never deletes people: people.household_id is set
--      back to NULL by ON DELETE SET NULL, and the member row survives;
--   4. the legacy free-text household_name / family_role / family_notes stay
--      on church_members, so no existing record loses the information it holds
--      before it is linked to a household unit.
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  family_name TEXT NOT NULL,
  head_member_id TEXT REFERENCES church_members(id) ON DELETE SET NULL,
  address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- One family name per church, so a household is found by name inside its own
-- tenant and two churches may each keep their own "Dela Cruz" household.
CREATE UNIQUE INDEX IF NOT EXISTS households_church_name_idx
  ON households (church_id, family_name);

-- Household heads are looked up by the profile screen on every open.
CREATE INDEX IF NOT EXISTS households_church_head_idx
  ON households (church_id, head_member_id);

ALTER TABLE church_members ADD COLUMN household_id TEXT
  REFERENCES households(id) ON DELETE SET NULL;

ALTER TABLE church_members ADD COLUMN household_role TEXT;

-- The member list filters by household, so the column is indexed with its
-- tenant key the same way every other tenant-owned column is.
CREATE INDEX IF NOT EXISTS church_members_church_household_idx
  ON church_members (church_id, household_id);
