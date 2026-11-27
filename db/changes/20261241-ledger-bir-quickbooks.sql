-- Accounting core: a double-entry ledger in the shape QuickBooks and Xero
-- expect, plus the Philippine BIR layer a non-profit church needs.
--
-- Nothing here replaces the existing finance tables. The offering, donation and
-- expense modules keep writing exactly as they do today; the ledger is posted
-- from those rows by one idempotent step, so both views of the same money agree.
--
-- Every amount stays an integer number of centavos.

-- ── Chart of accounts ────────────────────────────────────────────────────
-- `qb_type` holds the QuickBooks Online AccountType verbatim, so an export
-- needs no translation table of its own.
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  -- asset | liability | equity | income | expense
  account_class TEXT NOT NULL DEFAULT 'expense',
  -- Bank | Other Current Asset | Fixed Asset | Other Asset | Accounts Payable
  -- | Credit Card | Other Current Liability | Long Term Liability | Equity
  -- | Income | Other Income | Cost of Goods Sold | Expense | Other Expense
  qb_type TEXT NOT NULL DEFAULT 'Expense',
  -- debit | credit
  normal_side TEXT NOT NULL DEFAULT 'debit',
  -- The fund this account belongs to, when money in it is restricted.
  fund_id TEXT REFERENCES funds(id) ON DELETE SET NULL,
  -- Set once the account has been mapped into a real QuickBooks company file.
  qb_account_id TEXT,
  qb_account_name TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_accounts_church_code_idx ON ledger_accounts(church_id, code);

-- ── Journal entries ──────────────────────────────────────────────────────
-- One row per balanced document. Debits and credits live on the lines, so an
-- entry that does not balance can never be stored as posted.
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  -- JE-2026-0001. Empty only for a row this module did not originate.
  entry_no TEXT NOT NULL DEFAULT '',
  entry_date TEXT NOT NULL,
  memo TEXT,
  -- offering | donation | expense | transfer | adjustment | opening
  source_type TEXT,
  source_id TEXT,
  -- posted | void
  status TEXT NOT NULL DEFAULT 'posted',
  reversal_of TEXT,
  void_reason TEXT,
  -- The BIR document and tax treatment this entry carries, if any.
  tax_code_id TEXT,
  document_kind TEXT,
  document_no TEXT,
  vatable_minor INTEGER NOT NULL DEFAULT 0,
  vat_amount_minor INTEGER NOT NULL DEFAULT 0,
  vat_exempt_minor INTEGER NOT NULL DEFAULT 0,
  zero_rated_minor INTEGER NOT NULL DEFAULT 0,
  -- Which QuickBooks export batch carried this entry, if any.
  qb_export_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_church_no_idx
  ON journal_entries(church_id, entry_no) WHERE entry_no <> '';
CREATE INDEX IF NOT EXISTS journal_entries_church_date_idx ON journal_entries(church_id, entry_date);
CREATE INDEX IF NOT EXISTS journal_entries_church_source_idx ON journal_entries(church_id, source_type, source_id);
CREATE INDEX IF NOT EXISTS journal_entries_church_export_idx ON journal_entries(church_id, qb_export_id);

CREATE TABLE IF NOT EXISTS journal_lines (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  fund_id TEXT REFERENCES funds(id) ON DELETE SET NULL,
  debit_minor INTEGER NOT NULL DEFAULT 0,
  credit_minor INTEGER NOT NULL DEFAULT 0,
  memo TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS journal_lines_entry_idx ON journal_lines(entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_church_account_idx ON journal_lines(church_id, account_id);

-- ── Tax codes ────────────────────────────────────────────────────────────
-- A rate is never computed from memory. Each row carries the rate that applied
-- from a stated date, where that rate came from, and which BIR form consumes
-- it, so an old entry keeps the rate it was posted with.
CREATE TABLE IF NOT EXISTS tax_codes (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  -- vatable | vat-exempt | zero-rated | vat-withheld | income-tax-exempt
  kind TEXT NOT NULL,
  -- Basis points: 1200 = 12.00%.
  rate_bp INTEGER NOT NULL DEFAULT 0,
  -- 2550M | 2550Q | 2551Q | 1701Q | 1701 | 1601C | 0619E | 1601EQ | none
  bir_form TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  -- Where this rate was read from, e.g. "RA 12066, effective 2025-01-01".
  source TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS tax_codes_church_code_from_idx ON tax_codes(church_id, code, effective_from);

-- ── Official receipt / invoice series ────────────────────────────────────
-- A receipt is only an official document with a valid Authority to Print and a
-- registered series. Without both, the number is a reference and nothing more.
CREATE TABLE IF NOT EXISTS bir_document_series (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  -- official-receipt | sales-invoice | cash-invoice | acknowledgement-receipt
  document_kind TEXT NOT NULL,
  atp_no TEXT,
  prefix TEXT NOT NULL DEFAULT '',
  next_number INTEGER NOT NULL DEFAULT 1,
  padding INTEGER NOT NULL DEFAULT 6,
  effective_from TEXT,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS bir_document_series_church_kind_idx
  ON bir_document_series(church_id, document_kind);

-- ── BIR filings ──────────────────────────────────────────────────────────
-- The statutory deadline is worked out from a dated calendar in the code and
-- stored here, so a filed return keeps the due date it was actually judged by.
CREATE TABLE IF NOT EXISTS bir_filings (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  form_code TEXT NOT NULL,
  period_label TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  due_date TEXT NOT NULL,
  -- open | filed | paid | not-required
  status TEXT NOT NULL DEFAULT 'open',
  amount_minor INTEGER NOT NULL DEFAULT 0,
  reference TEXT,
  filed_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS bir_filings_church_form_period_idx
  ON bir_filings(church_id, form_code, period_label);
CREATE INDEX IF NOT EXISTS bir_filings_church_due_idx ON bir_filings(church_id, due_date);

-- ── QuickBooks export batches ────────────────────────────────────────────
-- One batch per church per period, unique. Exporting the same month twice
-- returns the batch that already exists instead of posting the money again --
-- the most common way an accounting hand-off doubles a church's books.
CREATE TABLE IF NOT EXISTS qb_export_batches (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  -- draft | exported | pushed
  status TEXT NOT NULL DEFAULT 'draft',
  entry_count INTEGER NOT NULL DEFAULT 0,
  total_debit_minor INTEGER NOT NULL DEFAULT 0,
  total_credit_minor INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT,
  reference TEXT,
  exported_at TEXT,
  pushed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS qb_export_batches_church_period_idx
  ON qb_export_batches(church_id, period_key);

-- ── Stewardship statement note ───────────────────────────────────────────
-- An annual giving statement is a thank-you letter for internal use. It must
-- never look like a BIR receipt, so the wording is stored per church once.
ALTER TABLE churches ADD COLUMN bir_registered_name TEXT;
ALTER TABLE churches ADD COLUMN bir_tin TEXT;
ALTER TABLE churches ADD COLUMN bir_rdo_code TEXT;
ALTER TABLE churches ADD COLUMN bir_exemption_basis TEXT;
