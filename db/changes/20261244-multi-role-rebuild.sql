-- Remove the last thing that still stops a person from holding several roles.
--
-- 20261243 widened the *named* index to (church_id, person_id, role_id) and added
-- the appointment columns. That was not enough: the original table was created
-- with an inline table-level constraint, `UNIQUE(church_id,person_id)`, which
-- SQLite stores as `sqlite_autoindex_person_role_assignments_2`. An auto-index
-- belongs to the table definition itself, so `DROP INDEX` cannot touch it - only
-- rebuilding the table can. Until this runs, the live database still refuses a
-- second role for the same person with a UNIQUE constraint failure, which is
-- exactly the thing the multi-role work needs to allow.
--
-- The rebuild is the standard SQLite shape: create the table again without the
-- inline constraint, copy every row across by name, drop the old table, rename.
-- Nothing references this table (no foreign key, no view, no trigger), so the
-- drop cannot cascade into other data. All five existing rows were copied out to
-- a file before this ran, and the row count is verified right after.
--
-- One-time migration: it is not re-runnable, by design. Running it twice would
-- try to copy the rebuilt table into itself.

CREATE TABLE person_role_assignments_rebuild (
  id TEXT PRIMARY KEY NOT NULL,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active',
  assigned_at TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  assigned_by TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'church'
);

INSERT INTO person_role_assignments_rebuild
  (id, church_id, person_id, role_id, status, assigned_at, expires_at, assigned_by, scope)
SELECT id, church_id, person_id, role_id, status, assigned_at, expires_at, assigned_by, scope
FROM person_role_assignments;

DROP TABLE person_role_assignments;

ALTER TABLE person_role_assignments_rebuild RENAME TO person_role_assignments;

-- One row per person and role: two rows for the same role on the same person are
-- still refused, which is what the old constraint was really protecting.
CREATE UNIQUE INDEX IF NOT EXISTS person_role_unique_idx
  ON person_role_assignments (church_id, person_id, role_id);

-- The resolver reads every live assignment for one person on every guarded
-- request, so that lookup keeps its own index.
CREATE INDEX IF NOT EXISTS person_role_person_idx
  ON person_role_assignments (church_id, person_id, status);
