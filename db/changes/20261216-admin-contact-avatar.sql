-- Migration: the platform console can edit an admin's phone and photo.
--
-- church_admins carried only name, email, title and status, so a platform owner
-- could not record the phone number or the R2 profile photo of the person who
-- runs a church. Both columns are nullable: every existing row stays valid and
-- the person row keeps its own copy.

ALTER TABLE church_admins ADD COLUMN phone TEXT;

ALTER TABLE church_admins ADD COLUMN avatar_url TEXT;
