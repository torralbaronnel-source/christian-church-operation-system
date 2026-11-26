-- Verified identity linking: two records that turn out to be one person.
--
-- Nothing is deleted and no membership is rewritten. The losing identity keeps
-- its row and points at the one that survives, so a card printed last year,
-- a scan log and an old export all still resolve to a real person instead of
-- becoming dangling text. Additive only.
--
-- `linked_by` records who decided it, because merging two people's records is
-- the one operation here that cannot be undone by reading the code.

CREATE TABLE IF NOT EXISTS identity_link_requests (
  id TEXT PRIMARY KEY,
  source_identity_id TEXT NOT NULL REFERENCES member_identities(id) ON DELETE CASCADE,
  target_identity_id TEXT NOT NULL REFERENCES member_identities(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'approved',
  reason TEXT,
  linked_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (current_timestamp),
  updated_at TEXT NOT NULL DEFAULT (current_timestamp)
);

CREATE INDEX IF NOT EXISTS identity_link_requests_pair_idx
  ON identity_link_requests (source_identity_id, target_identity_id);

-- One person cannot be linked twice as a source: the second attempt would
-- overwrite the first and lose the history.
CREATE UNIQUE INDEX IF NOT EXISTS identity_link_requests_source_idx
  ON identity_link_requests (source_identity_id)
  WHERE status = 'approved';
