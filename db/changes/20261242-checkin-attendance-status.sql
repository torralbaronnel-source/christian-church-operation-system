-- Whether a check-in is one of this church's members, or a guest.
--
-- A permanent pass names a person, not a church's count. Someone from another
-- church - a sister church, or a church in a different organization entirely -
-- turns up holding a real card, and until now the desk refused them because
-- their roll was not one this church may read. The usher's answer was "this
-- person has no membership here", which is true and useless: the person is
-- standing at the door.
--
-- So a pass from any church is received, and filed as a visitor. That keeps two
-- things honest at once: the guest is counted present for the service, and this
-- church's own membership does not grow by somebody who belongs elsewhere.
--
-- Additive: one column with a default. Every row written before this change was
-- a member of the church that ran the event, so the backfill is the default.
-- Nothing is deleted, and the duplicate rule is untouched.

ALTER TABLE event_checkins ADD COLUMN attendance_status TEXT NOT NULL DEFAULT 'member';

-- The desk asks "how many of the people here are guests", and a report of a
-- service reads the same question by event.
CREATE INDEX IF NOT EXISTS event_checkins_event_attendance_status_idx
  ON event_checkins (event_id, attendance_status);
