-- CCOS migration: church brand & identity customisation engine.
-- Adds the extra logo slots, the portal surface style, the corner radius and the
-- nomenclature blob that the self-service branding tab writes.
--
-- Every statement is "if not exists" in effect: ALTER TABLE ADD COLUMN fails on a
-- repeat run, so this file is applied once and re-read only by a database that
-- does not have these columns yet.

ALTER TABLE churches ADD COLUMN logo_dark_url TEXT;
ALTER TABLE churches ADD COLUMN logo_icon_url TEXT;
ALTER TABLE churches ADD COLUMN apple_touch_icon_url TEXT;

-- 'light' = white sidebar with a hairline border (default)
-- 'brand' = sidebar filled with the church primary colour
-- 'dark'  = charcoal slate sidebar
ALTER TABLE churches ADD COLUMN sidebar_style TEXT NOT NULL DEFAULT 'light';

-- 'compact' (4px) | 'standard' (6px) | 'rounded' (8px) | 'smooth' (12px)
ALTER TABLE churches ADD COLUMN border_radius TEXT NOT NULL DEFAULT 'standard';

-- Tagline / motto shown on the sign-in card and the public welcome page.
ALTER TABLE churches ADD COLUMN tagline TEXT;

-- JSON: the church's own words for leader, giving, groups and so on.
ALTER TABLE churches ADD COLUMN terminology_config TEXT;

-- JSON: digital member pass subtitle, hotline, signature image.
ALTER TABLE churches ADD COLUMN member_card_config TEXT;
