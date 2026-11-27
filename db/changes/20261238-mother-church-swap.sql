-- The Blessed Church is the mother church; Yes Team is its daughter.
--
-- The relationship was recorded the other way round: Yes Team held the parent
-- side and The Blessed Church the child side, which reads as if the youth team
-- planted the church that hosts it. The organization's headquarters already
-- pointed at The Blessed Church, so the two records disagreed.
--
-- Data correction only: no column, index or table changes. Idempotent - once
-- swapped, the WHERE no longer matches, so re-running this file does nothing.

UPDATE church_relationships
SET parent_church_id = 'cch_tbchurch_03',
    child_church_id  = 'cch_yesteam_03'
WHERE relationship_type = 'mother-daughter'
  AND parent_church_id = 'cch_yesteam_03'
  AND child_church_id  = 'cch_tbchurch_03';
