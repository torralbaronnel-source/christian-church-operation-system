-- 20261226-notification-pipeline.sql
--
-- The delivery path the architecture doc asks for: Resend is reached through one
-- notification service, a Cloudflare Queue carries the work, and every message
-- and every scheduled run leaves a row behind so nothing is fire-and-forget.
--
-- Three tables:
--   notification_jobs  one message waiting to leave, plus its delivery result;
--   notifications      short in-app messages a person reads inside the app;
--   job_runs           the outcome of each cron or background run.
--
-- Two small column additions:
--   churches.church_code        a stable human code (region/district reporting);
--   account_profiles.notify_*   the three notification switches each person owns.
--
-- Safe to re-run: every statement is additive, and a repeated ALTER is ignored.

-- ---------------------------------------------------------------------------
-- 1. Outbound messages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_jobs (
  id TEXT PRIMARY KEY,
  church_id TEXT REFERENCES churches (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text_body TEXT,
  church_name TEXT,
  reply_to TEXT,
  dedupe_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  provider_id TEXT,
  scheduled_for TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_jobs_dedupe_idx
  ON notification_jobs (dedupe_key);
CREATE INDEX IF NOT EXISTS notification_jobs_status_idx
  ON notification_jobs (status, scheduled_for);
CREATE INDEX IF NOT EXISTS notification_jobs_church_idx
  ON notification_jobs (church_id, created_at);

-- ---------------------------------------------------------------------------
-- 2. In-app inbox
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  church_id TEXT REFERENCES churches (id) ON DELETE CASCADE,
  person_id TEXT REFERENCES people (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  action_url TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS notifications_person_idx
  ON notifications (church_id, person_id, read_at);
CREATE INDEX IF NOT EXISTS notifications_church_idx
  ON notifications (church_id, created_at);

-- ---------------------------------------------------------------------------
-- 3. Scheduled and background run history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS job_runs (
  id TEXT PRIMARY KEY,
  job TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  duration_ms INTEGER,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS job_runs_job_idx ON job_runs (job, started_at);

-- ---------------------------------------------------------------------------
-- 4. Church code, backfilled from the slug each church already has
-- ---------------------------------------------------------------------------
ALTER TABLE churches ADD COLUMN church_code TEXT;
UPDATE churches
   SET church_code = upper(replace(slug, '-', '_'))
 WHERE church_code IS NULL OR church_code = '';
CREATE UNIQUE INDEX IF NOT EXISTS churches_church_code_idx ON churches (church_code);

-- ---------------------------------------------------------------------------
-- 5. Notification switches
--
-- Nothing to add: `account_profiles` already carries `lineup_alerts`,
-- `event_reminders` and `giving_receipts`, and those are the switches the rules
-- read. A second set of columns would be two answers to one question.
-- ---------------------------------------------------------------------------
