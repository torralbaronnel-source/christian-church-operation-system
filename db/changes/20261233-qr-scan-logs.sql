-- Every scan of a permanent pass, written down.
--
-- A scan is a sensitive act even when it records nothing: it asks the platform
-- who a person is. The trail therefore holds the outcome and its reason, and
-- never the token or the person's details, so a run of refused scans at one
-- church can be seen without the log becoming a copy of the member roll.
-- `credential_id` is nullable because a scan of an invented code has no
-- credential to name. Additive only: no existing table is touched.

CREATE TABLE IF NOT EXISTS qr_scan_logs (
  id TEXT PRIMARY KEY,
  credential_id TEXT REFERENCES member_qr_tokens(id) ON DELETE SET NULL,
  church_id TEXT REFERENCES churches(id) ON DELETE CASCADE,
  operation TEXT NOT NULL DEFAULT 'resolve',
  outcome TEXT NOT NULL,
  reason_code TEXT,
  scanned_at TEXT NOT NULL DEFAULT (current_timestamp),
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS qr_scan_logs_church_idx
  ON qr_scan_logs (church_id, scanned_at);

CREATE INDEX IF NOT EXISTS qr_scan_logs_outcome_idx
  ON qr_scan_logs (outcome, scanned_at);
