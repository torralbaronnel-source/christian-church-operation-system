-- Backfill the platform-wide identity for every member already on a roll.
--
-- The identity id is derived from the member id, so this file can be re-run
-- without creating a second identity for anyone. A row that already carries
-- `global_person_id` is left exactly as it is.
INSERT OR IGNORE INTO member_identities (id, status)
SELECT 'per_' || id, 'active' FROM church_members;

UPDATE church_members
SET global_person_id = 'per_' || id
WHERE global_person_id IS NULL;
