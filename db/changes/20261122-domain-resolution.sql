-- Migration: index for high-throughput edge hostname resolution.
-- Every request on a church's own domain looks its tenant up by status + domain.
CREATE INDEX IF NOT EXISTS churches_status_lookup_idx ON churches (status, custom_domain);

-- Normalize stored custom domains to the shape the resolver compares against:
-- lowercase, no protocol, no trailing slash.
UPDATE churches
SET custom_domain = RTRIM(LOWER(custom_domain), '/')
WHERE custom_domain IS NOT NULL;
