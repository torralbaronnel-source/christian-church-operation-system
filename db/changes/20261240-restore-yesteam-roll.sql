-- Restore YES TEAM's roll after a roll merge relabelled her people as JCFBCHURCH's.
--
-- The merge moved member rows by rewriting church_id, so every original YES TEAM
-- member began reading the mother church's name, and YES TEAM could no longer
-- start a transfer for them ("not in this church"). Ownership never needed that
-- rewrite: the mother church already reads and owns a daughter's records.
--
-- A row's own id still carries the home church it was created in
-- (mem_yesteam_002 was issued by YES TEAM), so the restore is exact, and the
-- NOT EXISTS guard means it can only ever run once.

UPDATE church_members
   SET church_id = 'cch_yesteam_03',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE church_id = 'cch_tbchurch_03'
   AND id LIKE 'mem_yesteam!_%' ESCAPE '!'
   AND id <> 'mem_yesteam_001'
   AND NOT EXISTS (
     SELECT 1 FROM church_members AS taken
      WHERE taken.church_id = 'cch_yesteam_03'
        AND taken.permanent_member_no = church_members.permanent_member_no
   );

-- Joyful Papilla is registered at both churches but is one person. Her own
-- record — the one YES TEAM issued first — is the live one, so she reads YES TEAM
-- on every shared list. The mother church's copy stays as an archived record:
-- nothing is thrown away, and the shared roll still lists her once.

UPDATE church_members
   SET status = 'active',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'mem_yesteam_001'
   AND church_id = 'cch_yesteam_03';

UPDATE church_members
   SET status = 'archived',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'mem_tbchurch_001'
   AND church_id = 'cch_tbchurch_03'
   AND global_person_id IN (
     SELECT global_person_id FROM church_members WHERE id = 'mem_yesteam_001'
   );
