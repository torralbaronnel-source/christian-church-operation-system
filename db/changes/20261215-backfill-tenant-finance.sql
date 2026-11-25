-- Backfill: give every church that already exists the ledger a newly provisioned
-- church now gets, so no tenant opens with a half-built finance module.
--
-- Why this was needed: the first churches were created before the finance seed
-- existed. gnccc ended up with four funds and one bank account but no cash box,
-- which is the account Sunday offerings land in.
--
-- Idempotent by kind, not by name: a church that already has a petty-cash box or
-- a bank keeps its own, whatever the treasurer called it (BDO Current, Petty
-- cash float...). Re-running this file inserts nothing.

INSERT INTO funds (id, church_id, name, kind, restriction)
SELECT 'fnd_' || c.slug || '_' || v.kind, c.id, v.name, v.kind, v.restriction
FROM churches c
CROSS JOIN (
  SELECT 'general' AS kind, 'General Fund' AS name, 'unrestricted' AS restriction
  UNION ALL SELECT 'building', 'Building Fund', 'temporarily-restricted'
  UNION ALL SELECT 'missions', 'Missions Fund', 'designated'
  UNION ALL SELECT 'benevolence', 'Benevolence Fund', 'discretionary'
) v
WHERE NOT EXISTS (
  SELECT 1 FROM funds f WHERE f.church_id = c.id AND f.kind = v.kind
)
AND NOT EXISTS (
  SELECT 1 FROM funds f WHERE f.church_id = c.id AND f.name = v.name
);

INSERT INTO finance_accounts (id, church_id, fund_id, name, kind, opening_balance)
SELECT 'acc_' || c.slug || '_cash', c.id,
       (SELECT f.id FROM funds f WHERE f.church_id = c.id AND f.kind = 'general' LIMIT 1),
       'Cash on hand', 'petty-cash', 0
FROM churches c
WHERE NOT EXISTS (
  SELECT 1 FROM finance_accounts a WHERE a.church_id = c.id AND a.kind = 'petty-cash'
);

INSERT INTO finance_accounts (id, church_id, fund_id, name, kind, opening_balance)
SELECT 'acc_' || c.slug || '_bank', c.id,
       (SELECT f.id FROM funds f WHERE f.church_id = c.id AND f.kind = 'general' LIMIT 1),
       'Bank account', 'bank', 0
FROM churches c
WHERE NOT EXISTS (
  SELECT 1 FROM finance_accounts a WHERE a.church_id = c.id AND a.kind = 'bank'
);
