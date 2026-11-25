-- Migration: prayer requests and the prayers counted against them.
--
-- Two doors into the same table: the public form on a church's own website (a
-- neighbour, a seeker, a member on their phone) and the portal (a signed-in
-- member, whose member id travels with the row).
--
-- The `confidentiality` column is the wall a request lives on, not a flag on a
-- public row: the public wall, the intercessory team, or the pastors-only vault.
-- Every read filters on it, so a screen that forgets to check cannot leak a
-- crisis note onto the public wall.

CREATE TABLE IF NOT EXISTS prayer_requests (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,

  requester_name TEXT NOT NULL,
  requester_email TEXT,
  requester_phone TEXT,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  submission_source TEXT NOT NULL DEFAULT 'portal',

  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  confidentiality TEXT NOT NULL DEFAULT 'public',
  urgency TEXT NOT NULL DEFAULT 'normal',

  status TEXT NOT NULL DEFAULT 'active',
  is_approved INTEGER NOT NULL DEFAULT 1,
  prayer_count INTEGER NOT NULL DEFAULT 0,

  praise_report TEXT,
  answered_at TEXT,

  assigned_pastor_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  pastoral_notes TEXT,

  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- Each tab reads one church, one wall, its live requests.
CREATE INDEX IF NOT EXISTS prayer_requests_church_idx
  ON prayer_requests (church_id, confidentiality, status);

-- The public wall asks for one church's approved requests, newest first.
CREATE INDEX IF NOT EXISTS prayer_requests_wall_idx
  ON prayer_requests (church_id, is_approved, created_at);

-- The hourly limit counts one address's recent submissions.
CREATE INDEX IF NOT EXISTS prayer_requests_ip_idx
  ON prayer_requests (church_id, ip_address, created_at);

-- One row per person who prayed, so a refresh cannot inflate a count. A guest has
-- no person id and is told apart by a hash of their address and browser instead.
CREATE TABLE IF NOT EXISTS prayer_interactions (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  prayer_request_id TEXT NOT NULL REFERENCES prayer_requests(id) ON DELETE CASCADE,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  visitor_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- A member counts once per request, however many times they tap.
CREATE UNIQUE INDEX IF NOT EXISTS prayer_interactions_person_idx
  ON prayer_interactions (prayer_request_id, person_id);

-- And a guest counts once per browser.
CREATE UNIQUE INDEX IF NOT EXISTS prayer_interactions_visitor_idx
  ON prayer_interactions (prayer_request_id, visitor_hash);
