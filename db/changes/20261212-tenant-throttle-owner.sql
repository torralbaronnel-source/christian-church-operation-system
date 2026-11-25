-- The sign-in attempt counter was keyed by a SHA-256 digest of
-- "<churchId>|<email>", so its rows carried no readable owner and a tenant purge
-- could not find them. The church is now stored beside the digest.
--
-- The counter's second row is per IP address and belongs to the whole platform,
-- so it stays NULL here and is deliberately not part of any tenant's bundle.
ALTER TABLE church_auth_throttle ADD COLUMN church_id TEXT;

CREATE INDEX IF NOT EXISTS church_auth_throttle_church_idx ON church_auth_throttle (church_id);
