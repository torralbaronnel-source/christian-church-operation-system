-- Profile pictures for a signed-in person.
--
-- The photo itself lives in the Cloudflare R2 bucket under
--   COSS profile picture/<church-slug>/<file>
-- and only its public address is stored here. The same address is copied onto
-- `people` and `church_members` so the picture shows in the directory, rosters
-- and check-in screens as well as on the sidebar account card.
--
-- Every statement is an ALTER TABLE ADD COLUMN, so running this twice is safe
-- for anyone using a script that skips columns that already exist.

ALTER TABLE account_profiles ADD COLUMN avatar_url TEXT;

ALTER TABLE people ADD COLUMN avatar_url TEXT;

ALTER TABLE church_members ADD COLUMN avatar_url TEXT;
