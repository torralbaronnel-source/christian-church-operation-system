-- Database 2 (the activity store) takes the three append-only evidence tables.
--
-- Database 1 stays the system of record; this file is applied to the SECOND
-- database only, with:
--   node scripts/apply-change.mjs db/changes/20261237-activity-tables.sql --target=activity
--
-- The columns are copied verbatim from the migrations that created them on
-- Database 1, so one Drizzle schema describes both. Two deliberate differences:
--   * no REFERENCES clauses — libSQL cannot enforce a foreign key to a table in
--     another database, and a dangling reference is worse than none;
--   * audit_logs gains a created_at index that already existed, plus the 15-day
--     retention needs it, so it is kept here too.

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL DEFAULT 'dev-console',
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  church_id TEXT,
  summary TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity, entity_id);

CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON audit_logs (created_at);

CREATE INDEX IF NOT EXISTS audit_logs_church_idx ON audit_logs (church_id, created_at);

CREATE TABLE IF NOT EXISTS qr_scan_logs (
  id TEXT PRIMARY KEY,
  credential_id TEXT,
  church_id TEXT,
  operation TEXT NOT NULL DEFAULT 'resolve',
  outcome TEXT NOT NULL,
  reason_code TEXT,
  scanned_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS qr_scan_logs_church_idx ON qr_scan_logs (church_id, scanned_at);

CREATE INDEX IF NOT EXISTS qr_scan_logs_outcome_idx ON qr_scan_logs (outcome, scanned_at);

CREATE TABLE IF NOT EXISTS data_access_logs (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  target_entity_id TEXT,
  target_member_no TEXT,
  ip_address TEXT,
  user_agent TEXT,
  justification TEXT,
  timestamp TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS access_logs_church_idx ON data_access_logs (church_id, timestamp);

CREATE INDEX IF NOT EXISTS access_logs_actor_idx ON data_access_logs (actor_email, action);
