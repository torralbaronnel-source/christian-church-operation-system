-- BIR filing evidence, and a registration that a mother organization may own.
--
-- Two gaps this closes:
--
-- 1. A return could be marked "filed" with nothing behind it. The brief is
--    explicit: a generated PDF is not a filed return. Filing needs a date, a
--    confirmation reference, a payment reference, a reviewer and an approver.
--    Those now have columns of their own, so the record can be inspected later.
--
-- 2. The taxpayer was assumed to be the local church. Two arrangements are real:
--    a church registered in its own right, and a congregation under a mother
--    organization whose TIN, RDO and filing obligations are the mother's. The
--    organization may therefore carry registration too; a church keeps its own
--    when recorded and inherits otherwise. No TIN is ever invented.

-- ── Filing evidence ───────────────────────────────────────────────────────
-- `reference` already exists and is the free-text note on the return. These are
-- the fields a BIR confirmation actually carries.
ALTER TABLE bir_filings ADD COLUMN confirmation_no TEXT;
ALTER TABLE bir_filings ADD COLUMN payment_reference TEXT;
ALTER TABLE bir_filings ADD COLUMN reviewed_by TEXT;
ALTER TABLE bir_filings ADD COLUMN approved_by TEXT;
ALTER TABLE bir_filings ADD COLUMN reviewed_at TEXT;
ALTER TABLE bir_filings ADD COLUMN approved_at TEXT;

-- ── Registration at organization level ────────────────────────────────────
-- Nullable on purpose: an organization that is not itself the taxpayer stays
-- as it is, and the local church's own registration keeps working.
ALTER TABLE organizations ADD COLUMN bir_registered_name TEXT;
ALTER TABLE organizations ADD COLUMN bir_tin TEXT;
ALTER TABLE organizations ADD COLUMN bir_rdo_code TEXT;
ALTER TABLE organizations ADD COLUMN bir_exemption_basis TEXT;
