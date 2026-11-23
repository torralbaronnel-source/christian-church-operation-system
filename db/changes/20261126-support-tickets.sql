-- CCOS: IT & support ticket desk (v2.9.0).
--
-- A church raises a ticket from its own portal; platform staff triage it in the
-- developer console. Two tables only:
--   support_tickets          one row per report, always tenant-scoped;
--   support_ticket_messages  the thread under one ticket, public or internal.
--
-- Rules kept here and in the schema:
--   1. every ticket carries church_id, so a church can never read another
--      church's tickets: the server helper filters by that column on every read;
--   2. an internal note (is_internal = 1) never leaves the developer console —
--      the church-side server function strips those rows before returning;
--   3. deleting a church removes its tickets, and deleting a ticket removes its
--      thread; neither ever deletes a person or a platform account.
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  ticket_number INTEGER NOT NULL,
  created_by_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_by_email TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'bug',
  module TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  assigned_staff_id TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
  system_context TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- The ticket number is unique across the platform, so staff can quote one
-- number on the phone and the church can find it from its own portal.
CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_number_idx
  ON support_tickets (ticket_number);

-- Every portal read is "my church's tickets, newest first".
CREATE INDEX IF NOT EXISTS support_tickets_church_idx
  ON support_tickets (church_id, status);

-- The console filters the queue by status and by type.
CREATE INDEX IF NOT EXISTS support_tickets_status_idx
  ON support_tickets (status, created_at);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  sender_type TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
);

-- A thread is always read by its ticket, oldest message first.
CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
  ON support_ticket_messages (ticket_id, created_at);
