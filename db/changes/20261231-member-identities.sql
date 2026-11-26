-- Multi-church identity architecture, phase 1 and 2.
--
-- The problem this fixes: `CCOS-2026-00001` is a church's own numbering, not a
-- person. Church A, Church B and Church C may each hand that number to a
-- different person, and a QR code built from the number would then identify
-- whoever the scanner happened to find first.
--
-- So the person gets their own platform-wide identity, the church keeps its
-- number, and the permanent QR carries an opaque random token that resolves to
-- the identity. All three statements are additive: nothing is dropped, no
-- existing number changes, and a roll row without an identity keeps working.

CREATE TABLE IF NOT EXISTS member_identities (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active',
  merged_into_id TEXT REFERENCES member_identities(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS member_identities_status_idx
  ON member_identities (status);

CREATE TABLE IF NOT EXISTS member_qr_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  identity_id TEXT NOT NULL REFERENCES member_identities(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active',
  revoked_at TEXT,
  revoked_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE UNIQUE INDEX IF NOT EXISTS member_qr_tokens_hash_idx
  ON member_qr_tokens (token_hash);

CREATE INDEX IF NOT EXISTS member_qr_tokens_identity_idx
  ON member_qr_tokens (identity_id, status);

-- SQLite refuses a column that references a table created later, so the
-- identity column is added after both tables exist. Re-running this file is
-- safe: `apply-change.mjs` reports the duplicate-column refusal and moves on.
ALTER TABLE church_members ADD COLUMN global_person_id TEXT REFERENCES member_identities(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS church_members_identity_idx
  ON church_members (global_person_id, church_id);
