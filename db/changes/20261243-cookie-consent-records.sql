-- A visitor's cookie choice, kept where it can be produced later.
--
-- RA 10173 (and the advertising rules that follow it) put the burden on the
-- controller to SHOW that permission was given — a checkbox in somebody else's
-- browser is not evidence, because it can be cleared and we cannot read it back.
-- So every decision is appended here the moment it is made.
--
-- Nothing identifying is stored. `subject_key` is a random value the visitor's
-- own browser makes up and keeps, so two rows from one browser can be told
-- apart from two rows from two browsers without learning who either person is.
-- No IP address and no user agent: those are personal data that the proof does
-- not need.

CREATE TABLE IF NOT EXISTS cookie_consent_records (
  id TEXT PRIMARY KEY,
  -- A random per-browser key. Not a person, not a device id we chose.
  subject_key TEXT NOT NULL,
  -- Which notice wording was on screen, so a later revision cannot be read back
  -- onto an older choice.
  banner_version TEXT NOT NULL,
  -- accept_all | decline_all | custom
  decision TEXT NOT NULL,
  functional INTEGER NOT NULL DEFAULT 0,
  analytics INTEGER NOT NULL DEFAULT 0,
  marketing INTEGER NOT NULL DEFAULT 0,
  -- The site the choice was made on (coss.life, a church address, and so on).
  site_host TEXT,
  -- The clock the visitor's browser reported, for display beside the choice.
  decided_at TEXT NOT NULL,
  -- Our own clock, which is the one that stands up as evidence.
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- One browser's history, newest last: "what did they agree to, and when did
-- they change it" is the question this table is asked.
CREATE UNIQUE INDEX IF NOT EXISTS cookie_consent_subject_idx
  ON cookie_consent_records (subject_key, banner_version, decided_at);

CREATE INDEX IF NOT EXISTS cookie_consent_created_idx
  ON cookie_consent_records (created_at);
