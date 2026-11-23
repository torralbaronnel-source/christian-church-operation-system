-- CCOS Roadmap v2.8 — Phases 2, 3 and 4.
--
-- Phase 2: the Sunday cash chain. An offering batch already records the dual
-- count; these columns record the sealed bag, who collected it, the moment two
-- counters handed it to the treasury, and the bank deposit that closes the
-- chain. `locked` keeps its meaning (posted to the ledger); the deposit is a
-- separate step so a treasury can bank on Monday what was counted on Sunday.
ALTER TABLE offering_batches ADD COLUMN bag_no TEXT;
ALTER TABLE offering_batches ADD COLUMN head_usher TEXT;
ALTER TABLE offering_batches ADD COLUMN handover_at TEXT;
ALTER TABLE offering_batches ADD COLUMN deposit_ref TEXT;
ALTER TABLE offering_batches ADD COLUMN deposit_at TEXT;
ALTER TABLE offering_batches ADD COLUMN deposit_minor INTEGER NOT NULL DEFAULT 0;

-- Phase 3: spiritual milestones, one row per step in a person's journey with
-- the officiant and place recorded. A milestone that has been printed gets a
-- certificate number and an issue date; the certificate screen renders those.
CREATE TABLE IF NOT EXISTS member_milestones (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES church_members(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                       -- decision | baptism | dedication | membership-class | wedding
  occurred_on TEXT NOT NULL,                -- YYYY-MM-DD
  officiant TEXT,
  location TEXT,
  witness TEXT,
  notes TEXT,
  certificate_no TEXT,                      -- set when the certificate is issued
  issued_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE INDEX IF NOT EXISTS member_milestones_member_idx
  ON member_milestones (church_id, member_id, occurred_on);
CREATE UNIQUE INDEX IF NOT EXISTS member_milestones_certificate_idx
  ON member_milestones (church_id, certificate_no);

-- Phase 4: a member moving between churches. `church_id` is the sending church
-- (the tenant that owns the row); the receiving church is `to_church_id`, and
-- only that church may accept. Both churches can see the request; nobody else.
CREATE TABLE IF NOT EXISTS member_transfers (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  to_church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES church_members(id) ON DELETE CASCADE,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'requested',  -- requested | cleared | accepted | declined | cancelled
  requested_by TEXT,
  effective_on TEXT,
  cleared_by TEXT,
  cleared_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);
CREATE INDEX IF NOT EXISTS member_transfers_from_idx
  ON member_transfers (church_id, status);
CREATE INDEX IF NOT EXISTS member_transfers_to_idx
  ON member_transfers (to_church_id, status);
