-- Backfill: every existing church admin joins their church's member roll.
--
-- Provisioning now enrolls the first admin automatically, but churches created
-- before that rule existed have admins with no roll row — invisible on the
-- Member Directory they are meant to administer.
--
-- Idempotent: an admin whose email is already on the roll (compared
-- case-insensitively, the way the app matches it) is skipped, and the derived id
-- is inserted with OR IGNORE so a re-run cannot collide. A church with no
-- missing admins produces no rows at all.

WITH taken AS (
  -- The highest permanent number already issued in each church.
  SELECT
    cm.church_id AS church_id,
    MAX(
      CASE
        WHEN cm.permanent_member_no GLOB 'CCOS-[0-9][0-9][0-9][0-9]-[0-9]*'
          THEN CAST(substr(cm.permanent_member_no, 11) AS INTEGER)
        ELSE 0
      END
    ) AS highest
  FROM church_members cm
  GROUP BY cm.church_id
),
counters AS (
  SELECT church_id, MAX(last_issued) AS last_issued
  FROM member_number_counters
  GROUP BY church_id
),
missing AS (
  SELECT
    ca.church_id AS church_id,
    ca.email AS email,
    ca.phone AS phone,
    ca.title AS title,
    COALESCE(NULLIF(trim(ca.full_name), ''), trim(ca.email)) AS display_name,
    ROW_NUMBER() OVER (
      PARTITION BY ca.church_id
      ORDER BY ca.created_at, ca.id
    ) AS rn
  FROM church_admins ca
  WHERE ca.email IS NOT NULL
    AND trim(ca.email) <> ''
    AND NOT EXISTS (
      SELECT 1
      FROM church_members cm
      WHERE cm.church_id = ca.church_id
        AND lower(trim(cm.email)) = lower(trim(ca.email))
    )
)
INSERT OR IGNORE INTO church_members (
  id,
  church_id,
  permanent_member_no,
  title,
  first_name,
  last_name,
  email,
  phone,
  status,
  ministry,
  created_at,
  updated_at
)
SELECT
  'mem_' || (SELECT c.slug FROM churches c WHERE c.id = m.church_id) || '_adm' || m.rn,
  m.church_id,
  'CCOS-2026-' || printf(
    '%05d',
    COALESCE(
      (
        SELECT MAX(v)
        FROM (
          SELECT t.highest AS v FROM taken t WHERE t.church_id = m.church_id
          UNION ALL
          SELECT k.last_issued FROM counters k WHERE k.church_id = m.church_id
        )
      ),
      0
    ) + m.rn
  ),
  NULLIF(trim(COALESCE(m.title, '')), ''),
  trim(substr(m.display_name, 1, instr(m.display_name || ' ', ' ') - 1)),
  CASE
    WHEN instr(trim(m.display_name), ' ') > 0
      THEN trim(substr(trim(m.display_name), instr(trim(m.display_name), ' ') + 1))
    ELSE trim(substr(m.display_name, 1, instr(m.display_name || ' ', ' ') - 1))
  END,
  lower(trim(m.email)),
  NULLIF(trim(COALESCE(m.phone, '')), ''),
  'active',
  NULL,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM missing m;
