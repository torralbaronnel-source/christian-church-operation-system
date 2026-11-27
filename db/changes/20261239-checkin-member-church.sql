-- Which church's roll a check-in came from, and a duplicate rule that knows it.
--
-- A shared register means one event can be attended by two churches' members,
-- and those two churches may each print the same number: "CCOS-2026-00001" is
-- one person at The Blessed Church and a different person at Yes Team. The old
-- unique rule was (event_id, member_no) on its own, so the second of those two
-- people could not be marked present at the same service - the insert hit the
-- index and the desk answered with a database sentence.
--
-- `member_church_id` is the roll the person was found on, which is not always
-- the church that ran the event. A member of the daughter church who attends
-- the mother church's service is still on her own roll with her own number.
--
-- Additive: one nullable column, one backfill, and the unique rule widened to
-- include it. No row is deleted or rewritten beyond the new column.

ALTER TABLE event_checkins ADD COLUMN member_church_id TEXT;

-- Every existing check-in was written before a shared register existed, so the
-- roll it came from was, by definition, the church that ran the event.
UPDATE event_checkins
SET member_church_id = church_id
WHERE member_church_id IS NULL OR member_church_id = '';

-- The old rule was too strict for a shared register: it refused a second
-- church's member at the same event. Drop it and replace it.
DROP INDEX IF EXISTS event_checkins_event_member_idx;

-- One person may be present once per event. A person is identified by their
-- number *plus* the roll it belongs to, and COALESCE keeps the guarantee even
-- for a row written without a roll, because SQLite treats NULLs as distinct.
CREATE UNIQUE INDEX IF NOT EXISTS event_checkins_event_member_church_idx
  ON event_checkins (event_id, member_no, COALESCE(member_church_id, ''));

-- The desk asks "which of these people are already present" for one event, and
-- a member's own history asks the same question by roll and number.
CREATE INDEX IF NOT EXISTS event_checkins_member_church_idx
  ON event_checkins (member_church_id, member_no);
