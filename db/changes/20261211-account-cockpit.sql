-- Profile cockpit columns for the signed-in person:
--   console preferences (theme, scanner cue, notification choices),
--   a presence/duty status shown on the account card, and
--   emergency contact details for volunteer events and camps.
-- Every column has a default or is nullable, so existing rows stay valid.

ALTER TABLE account_profiles ADD COLUMN theme_mode TEXT NOT NULL DEFAULT 'light';
ALTER TABLE account_profiles ADD COLUMN duty_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE account_profiles ADD COLUMN scanner_beep INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_profiles ADD COLUMN lineup_alerts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_profiles ADD COLUMN event_reminders INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_profiles ADD COLUMN giving_receipts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_profiles ADD COLUMN emergency_contact_name TEXT;
ALTER TABLE account_profiles ADD COLUMN emergency_contact_phone TEXT;
