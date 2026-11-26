-- A cover photo and a longer story for each event, plus the day it retires.
--
-- Three nullable columns, nothing rewritten: an event scheduled before this
-- change simply has no photo and no long body, and the page falls back to the
-- plain card it drew yesterday. Additive only.
--
-- `archived_at` is the moment the schedule stopped showing an event. The row is
-- never deleted: the attendance recorded against it is evidence, and a church
-- that scrolls back a year should still find its own history.

ALTER TABLE church_events ADD COLUMN cover_image_url TEXT;
ALTER TABLE church_events ADD COLUMN body TEXT;
ALTER TABLE church_events ADD COLUMN archived_at TEXT;

-- The schedule reads "everything for this church that is not archived", so that
-- is the pair the index carries.
CREATE INDEX IF NOT EXISTS church_events_church_archived_idx
  ON church_events (church_id, archived_at);
