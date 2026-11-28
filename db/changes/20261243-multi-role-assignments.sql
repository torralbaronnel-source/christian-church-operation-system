-- One person may hold several roles at once, and their permissions are merged.
--
-- Until now a seat could name exactly one role: the table carried
-- `person_role_scope_idx`, unique on (church_id, person_id). That was right for a
-- church whose only job titles were usher and treasurer, and wrong the moment one
-- volunteer is a Treasurer, a Youth Leader and a Worship Leader together. The old
-- shape forced an administrator to pick one role and then hand-tick the other two
-- as individual exceptions - which is exactly the thing the exceptions list must
-- never be used for, because an exception is an audited one-off, not a job.
--
-- So the unique rule widens from "one role per person" to "one row per person and
-- role". Two rows for the same role on the same person are still refused, which is
-- what the old index was really protecting.
--
-- The new columns make an assignment an appointment rather than a label:
--   status      active | revoked - a revoked row is kept so the history reads
--   assigned_at when the appointment began
--   expires_at  when it lapses by itself, for a term-limited office
--   assigned_by who made the appointment
--   scope       the organizational scope the appointment is valid in
--
-- Additive and non-destructive: nothing is dropped but the narrow index, and every
-- existing row keeps working as a single active, non-expiring assignment.

ALTER TABLE person_role_assignments ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE person_role_assignments ADD COLUMN assigned_at TEXT NOT NULL DEFAULT '';
ALTER TABLE person_role_assignments ADD COLUMN expires_at TEXT;
ALTER TABLE person_role_assignments ADD COLUMN assigned_by TEXT NOT NULL DEFAULT '';
ALTER TABLE person_role_assignments ADD COLUMN scope TEXT NOT NULL DEFAULT 'church';

-- A row written before this change was made the day it appeared; the exact time
-- was not recorded, so the migration day stands in rather than an empty cell.
UPDATE person_role_assignments SET assigned_at = current_timestamp WHERE assigned_at = '';

-- Widen the uniqueness rule: one row per person and role, not one per person.
DROP INDEX IF EXISTS person_role_scope_idx;
CREATE UNIQUE INDEX IF NOT EXISTS person_role_unique_idx
  ON person_role_assignments (church_id, person_id, role_id);

-- The resolver reads every live assignment for one person on every guarded
-- request, so that lookup gets its own index.
CREATE INDEX IF NOT EXISTS person_role_person_idx
  ON person_role_assignments (church_id, person_id, status);
