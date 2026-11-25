-- 20261227-drop-duplicate-notification-columns.sql
--
-- `20261226` briefly added `notify_roster`, `notify_events` and `notify_giving`
-- to `account_profiles`, then it turned out the same three switches already
-- exist as `lineup_alerts`, `event_reminders` and `giving_receipts` and are what
-- the settings screen writes. One question, one column: the duplicates go.
--
-- The notification rules read the original three, so nothing else changes.

ALTER TABLE account_profiles DROP COLUMN notify_roster;
ALTER TABLE account_profiles DROP COLUMN notify_events;
ALTER TABLE account_profiles DROP COLUMN notify_giving;
