-- The church's Data Protection Officer and its incident log.
--
-- One row per church, created the first time an officer is saved. A church with
-- no row has simply not named one yet, which the privacy screen reports as a gap
-- rather than as compliance.

CREATE TABLE IF NOT EXISTS "church_privacy_settings" (
  "church_id" text PRIMARY KEY NOT NULL REFERENCES "churches" ("id") ON DELETE CASCADE,
  "dpo_name" text,
  "dpo_email" text,
  "dpo_phone" text,
  "privacy_manual_url" text,
  "incident_log" text,
  "created_at" text NOT NULL DEFAULT (current_timestamp),
  "updated_at" text NOT NULL DEFAULT (current_timestamp)
);
