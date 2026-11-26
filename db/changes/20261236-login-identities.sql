-- One email address = one login, recorded platform-wide.
--
-- The problem this fixes: WorkOS keys a person by email, but every row that
-- points at a login (`people`, `church_admins`, `church_members`) is owned by a
-- church. So the same address can exist in five churches with nobody recording
-- that all five are the same login — and a creation flow that skips the WorkOS
-- lookup mints a second account for one person, which then breaks sign-in for
-- the church they already had.
--
-- This table is the single answer to "does this address already sign in?". It
-- stores the address in its canonical form (trimmed, lower-cased) and the WorkOS
-- user id it resolves to. It is additive: nothing is dropped, no church row is
-- rewritten, and a row may exist before its WorkOS id is known (someone invited
-- but not yet accepted).
--
-- Per-church duplicate emails stay legal — one person may serve two churches,
-- and each church keeps its own role, roll row and member number. What the
-- unique index forbids is two different logins for one address.

CREATE TABLE IF NOT EXISTS login_identities (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  workos_user_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  first_church_id TEXT,
  last_church_id TEXT,
  link_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- The guardrail itself: one canonical address can never be claimed twice.
CREATE UNIQUE INDEX IF NOT EXISTS login_identities_email_idx
  ON login_identities (email);

CREATE INDEX IF NOT EXISTS login_identities_workos_idx
  ON login_identities (workos_user_id);

-- Backfill the addresses already in use, so the guardrail protects the past
-- rather than only the future. The earliest church wins as the home church and
-- the identity id is the canonical address itself.
INSERT OR IGNORE INTO login_identities (id, email, workos_user_id, first_church_id, last_church_id, link_count)
SELECT
  lower(trim(p.email)) AS id,
  lower(trim(p.email)) AS email,
  (
    SELECT max(trim(a.workos_user_id))
    FROM people a
    WHERE lower(trim(a.email)) = lower(trim(p.email))
      AND a.workos_user_id IS NOT NULL
      AND trim(a.workos_user_id) <> ''
  ) AS workos_user_id,
  min(p.church_id) AS first_church_id,
  min(p.church_id) AS last_church_id,
  count(DISTINCT p.church_id) AS link_count
FROM people p
WHERE p.email IS NOT NULL AND trim(p.email) <> ''
GROUP BY lower(trim(p.email));

INSERT OR IGNORE INTO login_identities (id, email, workos_user_id, first_church_id, last_church_id, link_count)
SELECT
  lower(trim(a.email)),
  lower(trim(a.email)),
  (
    SELECT max(trim(b.workos_user_id))
    FROM church_admins b
    WHERE lower(trim(b.email)) = lower(trim(a.email))
      AND b.workos_user_id IS NOT NULL
      AND trim(b.workos_user_id) <> ''
  ),
  min(a.church_id),
  min(a.church_id),
  0
FROM church_admins a
WHERE a.email IS NOT NULL AND trim(a.email) <> ''
GROUP BY lower(trim(a.email));

-- An address that already signs in somewhere is a known login everywhere.
UPDATE login_identities
SET updated_at = current_timestamp
WHERE status = 'active';
