-- Migration: switch the Prayer Requests module on for churches that already exist.
--
-- A new tenant gets every module in the catalogue, so nothing is needed there.
-- A church created before this module existed holds its own list, and a module
-- that is not on that list is closed to every role — the Platform Owner
-- included. Without this, the new screen would open on "Module not activated"
-- for every existing church.
--
-- The guard makes it safe to run again: a church that already lists "prayer" is
-- left alone, and a church whose setting is not readable JSON is skipped rather
-- than overwritten.

UPDATE churches
SET enabled_modules = json_insert(enabled_modules, '$[#]', 'prayer')
WHERE enabled_modules IS NOT NULL
  AND json_valid(enabled_modules)
  AND json_type(enabled_modules) = 'array'
  AND NOT EXISTS (
    SELECT 1 FROM json_each(churches.enabled_modules) WHERE json_each.value = 'prayer'
  );
