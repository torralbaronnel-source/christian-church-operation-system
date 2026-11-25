-- Retire the `finance.users` grants.
--
-- The finance team tab moved into User Management, so the section id is gone from
-- the catalogue. Its grants were left behind, and the access reader parsed every
-- stored grant against the current catalogue - so one retired name made the whole
-- finance page fail to load for every role that held it. The reader now skips
-- retired names; this removes the rows so the permission matrix stops showing a
-- tab that no longer exists.
--
-- Safe to re-run: it only deletes rows naming the retired resource.

DELETE FROM role_permissions
WHERE resource = 'finance.users';

DELETE FROM user_permission_overrides
WHERE resource = 'finance.users';
