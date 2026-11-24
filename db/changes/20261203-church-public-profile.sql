-- CCOS: the church's public welcome page (v2.11.0).
--
-- A visitor who is not signed in lands on the church's own address and sees the
-- church's public welcome page before the portal: name, welcome message, service
-- times, where the campus is, and a way in for members.
--
-- These five columns are *public* by design. They are shown to anyone who opens
-- the church's domain, so nothing pastoral, financial or personal may ever be
-- stored here. They are also re-written by the church's administrators from the
-- portal, not by platform staff in the developer console.
--
-- Rules kept here and in the code:
--   1. `service_times` is a JSON array: [{"label":"Sunday Celebration","time":"10:00 AM"}]
--   2. all five columns are nullable, so an existing church keeps rendering its
--      welcome page with the neutral defaults until an admin fills them in;
--   3. `campus_address` is one free-text block (the page prints it with line breaks).

ALTER TABLE churches ADD COLUMN welcome_message TEXT;
ALTER TABLE churches ADD COLUMN service_times TEXT;
ALTER TABLE churches ADD COLUMN campus_address TEXT;
ALTER TABLE churches ADD COLUMN contact_phone TEXT;
ALTER TABLE churches ADD COLUMN giving_url TEXT;
