-- CCOS migration: platform branding and tenant governance.
--
-- Two jobs:
--   1. One master row for the platform's own identity (name, logos, watermark
--      policy, console theme). The console owns it; every church inherits the
--      decision from it.
--   2. Four governance columns on `churches`, so the console can lock a
--      church's branding and record the last audit score for that tenant.
--
-- Everything is additive and re-runnable: no column is dropped and no row is
-- deleted, so production data is untouched.

-- 1. Master platform settings: exactly one row, keyed `platform_master`.
CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY NOT NULL DEFAULT 'platform_master',
  platform_name TEXT NOT NULL DEFAULT 'CCOS',
  tagline TEXT DEFAULT 'Next-Generation Church Management & Operations Platform',
  company_name TEXT DEFAULT 'NextLevelPanel Technologies',
  support_email TEXT DEFAULT 'support@nextlevelpanel.site',
  public_url TEXT DEFAULT 'https://nextlevelpanel.site',
  logo_light_url TEXT,
  logo_dark_url TEXT,
  logo_icon_url TEXT,
  favicon_url TEXT,
  og_image_url TEXT,
  watermark_policy TEXT NOT NULL DEFAULT 'tenant_toggleable',
  watermark_custom_text TEXT DEFAULT 'Powered by CCOS',
  watermark_link_url TEXT DEFAULT 'https://nextlevelpanel.site',
  admin_console_theme TEXT NOT NULL DEFAULT 'slate',
  admin_density TEXT NOT NULL DEFAULT 'standard',
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

INSERT OR IGNORE INTO platform_settings (id, platform_name, tagline, public_url)
VALUES ('platform_master', 'CCOS', 'Next-Generation Church Operations Platform', 'https://nextlevelpanel.site');

-- 2. Tenant governance on `churches`.
ALTER TABLE churches ADD COLUMN branding_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE churches ADD COLUMN applied_preset_id TEXT DEFAULT 'custom';
ALTER TABLE churches ADD COLUMN contrast_audit_score REAL DEFAULT 100.0;
ALTER TABLE churches ADD COLUMN last_branding_audit_at TEXT;

CREATE INDEX IF NOT EXISTS churches_branding_governance_idx
ON churches (branding_locked, applied_preset_id, status);
