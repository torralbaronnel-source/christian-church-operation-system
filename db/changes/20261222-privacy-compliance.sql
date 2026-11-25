-- Church privacy compliance (RA 10173) — consent, access logs and data requests.
--
-- Three new tables, nothing altered. Every existing row keeps working: a church
-- with no consent records simply has no records yet, and the screens treat that
-- as "not captured", never as "consent given".
--
-- Applied with: node scripts/apply-change.mjs db/changes/20261222-privacy-compliance.sql

CREATE TABLE IF NOT EXISTS "member_consent_records" (
  "id" text PRIMARY KEY NOT NULL,
  "church_id" text NOT NULL REFERENCES "churches" ("id") ON DELETE CASCADE,
  "member_id" text REFERENCES "church_members" ("id") ON DELETE CASCADE,
  "person_id" text REFERENCES "people" ("id") ON DELETE SET NULL,
  "consent_type" text NOT NULL,
  "version" text NOT NULL DEFAULT '2026.1',
  "granted" integer NOT NULL DEFAULT 1,
  "allow_directory_listing" integer NOT NULL DEFAULT 0,
  "allow_media_release" integer NOT NULL DEFAULT 0,
  "allow_broadcast_sms" integer NOT NULL DEFAULT 1,
  "captured_via" text NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "witnessed_by_admin_id" text,
  "granted_at" text NOT NULL DEFAULT (current_timestamp),
  "revoked_at" text
);

CREATE INDEX IF NOT EXISTS "consent_church_member_idx"
  ON "member_consent_records" ("church_id", "member_id");

CREATE INDEX IF NOT EXISTS "consent_type_idx"
  ON "member_consent_records" ("church_id", "consent_type");

CREATE TABLE IF NOT EXISTS "data_access_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "church_id" text NOT NULL REFERENCES "churches" ("id") ON DELETE CASCADE,
  "actor_email" text NOT NULL,
  "actor_role" text NOT NULL,
  "action" text NOT NULL,
  "resource" text NOT NULL,
  "target_entity_id" text,
  "target_member_no" text,
  "ip_address" text,
  "user_agent" text,
  "justification" text,
  "timestamp" text NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS "access_logs_church_idx"
  ON "data_access_logs" ("church_id", "timestamp");

CREATE INDEX IF NOT EXISTS "access_logs_actor_idx"
  ON "data_access_logs" ("actor_email", "action");

CREATE TABLE IF NOT EXISTS "member_data_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "church_id" text NOT NULL REFERENCES "churches" ("id") ON DELETE CASCADE,
  "member_id" text REFERENCES "church_members" ("id") ON DELETE SET NULL,
  "member_no" text,
  "request_type" text NOT NULL,
  "requested_by_email" text NOT NULL,
  "details" text,
  "reason" text,
  "status" text NOT NULL DEFAULT 'pending',
  "decided_by" text,
  "decided_at" text,
  "decision_note" text,
  "completed_at" text,
  "created_at" text NOT NULL DEFAULT (current_timestamp),
  "updated_at" text NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS "data_requests_church_idx"
  ON "member_data_requests" ("church_id", "status");

CREATE INDEX IF NOT EXISTS "data_requests_member_idx"
  ON "member_data_requests" ("church_id", "member_id");
