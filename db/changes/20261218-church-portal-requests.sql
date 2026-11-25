-- Migration: church portal requests (the public /get-started application).
--
-- A church leader applies for their own portal from the platform website. Nothing
-- goes live until a platform developer reviews the row here and approves it in
-- the console, which is when the tenant, its money accounts, its WorkOS identity
-- and its member roll are created.
--
-- The row keeps the application itself (church profile, who is asking, why) and
-- the review trail (who decided, when, and what they wrote down). The name a
-- person types is kept exactly as typed: this is a record of what was submitted,
-- not a copy of the tenant, so re-reading it later must show the original.

CREATE TABLE IF NOT EXISTS church_portal_requests (
  id TEXT PRIMARY KEY,
  church_name TEXT NOT NULL,
  desired_slug TEXT NOT NULL,
  denomination_or_network TEXT,
  city TEXT NOT NULL,
  province TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Philippines',
  requester_full_name TEXT NOT NULL,
  requester_role TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  requester_phone TEXT NOT NULL,
  approx_congregation_size TEXT NOT NULL,
  current_system_used TEXT,
  request_reason TEXT NOT NULL,
  target_launch_date TEXT,
  priority_modules TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT,
  reviewed_at TEXT,
  reviewer_notes TEXT,
  rejection_reason TEXT,
  provisioned_church_id TEXT REFERENCES churches(id),
  provisioned_at TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- The console always asks for one status at a time, newest first.
CREATE INDEX IF NOT EXISTS church_portal_requests_status_idx
  ON church_portal_requests (status, created_at);

-- Two churches cannot claim the same address; the review drawer looks a slug up.
CREATE INDEX IF NOT EXISTS church_portal_requests_slug_idx
  ON church_portal_requests (desired_slug);

-- An approved request points at the tenant it created.
CREATE INDEX IF NOT EXISTS church_portal_requests_church_idx
  ON church_portal_requests (provisioned_church_id);
