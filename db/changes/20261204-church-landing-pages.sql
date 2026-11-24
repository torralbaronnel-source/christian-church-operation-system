-- Migration: 20261204-church-landing-pages.sql
-- Description: The church public landing page — the website a visitor sees on
-- the church's own address while signed out. One row per church; the service
-- times, bulletins and giving channels are stored as JSON lists.

CREATE TABLE IF NOT EXISTS church_landing_pages (
  id TEXT PRIMARY KEY,                        -- clp_<slug>_<nn>
  church_id TEXT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  is_published INTEGER NOT NULL DEFAULT 1,

  hero_badge TEXT,
  hero_title TEXT,
  hero_subtitle TEXT,
  hero_image_url TEXT,
  hero_primary_cta_text TEXT,
  hero_primary_cta_link TEXT,
  hero_secondary_cta_text TEXT,
  hero_secondary_cta_link TEXT,

  services_json TEXT NOT NULL DEFAULT '[]',
  announcements_json TEXT NOT NULL DEFAULT '[]',
  giving_channels_json TEXT NOT NULL DEFAULT '[]',

  pastor_name TEXT,
  pastor_title TEXT,
  pastor_image_url TEXT,
  pastor_greeting TEXT,
  pastor_message TEXT,
  pastor_quote TEXT,

  giving_title TEXT,
  giving_verse TEXT,
  giving_instructions TEXT,

  campus_address TEXT,
  google_maps_url TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  facebook_url TEXT,
  youtube_url TEXT,
  instagram_url TEXT,

  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS church_landing_pages_church_idx
  ON church_landing_pages (church_id);
