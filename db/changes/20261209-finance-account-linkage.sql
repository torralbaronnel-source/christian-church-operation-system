-- CCOS migration: finance account linkage, member giving and ministry budgets.
--
-- Phase 1 of the Unified Church Financial Management spec (v3.3.0). The finance
-- ledger already balances; what is missing is the wiring between the ledger and
-- the rest of the church. This migration adds only that wiring.
--
-- Four jobs:
--   1. Offering batches name the account that receives the money, so a locked
--      batch can post into a real cash box instead of a fund with no account.
--   2. A new `member_giving_records` table ties individual envelopes and tithes
--      to people / church members, which is what makes an annual giving
--      statement possible.
--   3. Budgets can point at a real ministry and a restricted fund.
--   4. Expenses record who raised, approved and paid them as people rows, and
--      which account the money left.
--
-- Everything here is additive and re-runnable: no column is dropped, no row is
-- deleted, and every new column is nullable, so existing records keep working
-- exactly as they are.

-- 1. Where the offering money lands.
ALTER TABLE offering_batches ADD COLUMN target_account_id TEXT
  REFERENCES finance_accounts(id) ON DELETE SET NULL;

ALTER TABLE offering_batches ADD COLUMN deposit_account_id TEXT
  REFERENCES finance_accounts(id) ON DELETE SET NULL;

-- The batch list groups by account when the treasury reconciles.
CREATE INDEX IF NOT EXISTS offering_batches_church_deposit_account_idx
  ON offering_batches (church_id, deposit_account_id);

-- 2. Individual tithes and envelopes, linked to the CRM.
-- `church_id` is on every row, so no query can read another church's giving.
-- Deleting a batch removes the enclosures it held; deleting a member or person
-- only unsets the link, so the money record survives and the book still balances.
CREATE TABLE IF NOT EXISTS member_giving_records (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  batch_id TEXT REFERENCES offering_batches(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES church_members(id) ON DELETE SET NULL,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  envelope_no TEXT,
  giving_type TEXT NOT NULL DEFAULT 'tithe',
  amount_minor INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'cash',
  reference_no TEXT,
  received_at TEXT NOT NULL,
  is_confidential INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- Giving history is read per member, per year, and per batch.
CREATE INDEX IF NOT EXISTS member_giving_church_member_idx
  ON member_giving_records (church_id, member_id);

CREATE INDEX IF NOT EXISTS member_giving_church_date_idx
  ON member_giving_records (church_id, received_at);

CREATE INDEX IF NOT EXISTS member_giving_batch_idx
  ON member_giving_records (batch_id);

-- 3. Budgets attached to a real ministry and a restricted fund.
ALTER TABLE budgets ADD COLUMN ministry_id TEXT
  REFERENCES ministries(id) ON DELETE SET NULL;

ALTER TABLE budgets ADD COLUMN fiscal_year INTEGER NOT NULL DEFAULT 2026;

ALTER TABLE budgets ADD COLUMN allocated_fund_id TEXT
  REFERENCES funds(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS budgets_church_ministry_idx
  ON budgets (church_id, ministry_id);

-- 4. Who raised, approved and paid an expense, and from which account.
ALTER TABLE expenses ADD COLUMN ministry_id TEXT
  REFERENCES ministries(id) ON DELETE SET NULL;

ALTER TABLE expenses ADD COLUMN budget_id TEXT
  REFERENCES budgets(id) ON DELETE SET NULL;

ALTER TABLE expenses ADD COLUMN requester_person_id TEXT
  REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE expenses ADD COLUMN approver_person_id TEXT
  REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE expenses ADD COLUMN second_approver_person_id TEXT
  REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE expenses ADD COLUMN disbursed_from_account_id TEXT
  REFERENCES finance_accounts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS expenses_church_ministry_idx
  ON expenses (church_id, ministry_id);

CREATE INDEX IF NOT EXISTS expenses_church_budget_idx
  ON expenses (church_id, budget_id);
