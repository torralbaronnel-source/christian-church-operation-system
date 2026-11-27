import { createClient, type Client } from "@libsql/client";

// Server-only Turso client for the ACTIVITY store (Database 2).
//
// The platform runs on two databases with two different jobs: Database 1 is the
// system of record (identity, membership, money, tenancy), and Database 2 holds
// append-heavy evidence — the audit trail, the scan trail and the privacy read
// log. They sit in separate Turso organisations, so their read allowances are
// metered separately; that is the whole reason for the split.
//
// Never import this from a route/component file — call it from *.server.ts.

/** How the activity store is addressed. Both spellings are accepted. */
const URL_NAMES = ["TURSO2_DATABASE_URL", "ACTIVITY_DATABASE_URL"] as const;
const TOKEN_NAMES = ["TURSO2_AUTH_TOKEN", "ACTIVITY_DATABASE_TOKEN"] as const;

let cached: Client | undefined;
let resolved: { url: string; authToken: string } | null | undefined;

/** Trim surrounding quotes: values copied out of a .env file often keep them. */
function envValue(name: string): string | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  return raw.trim().replace(/"/g, "").replace(/'/g, "") || undefined;
}

/**
 * The activity database's address, or null when it is not configured.
 *
 * Null is not an error: a stand-alone deployment (or a test) may have only one
 * database, and then every log write belongs on Database 1 exactly as before.
 */
export function activityCredentials(): { url: string; authToken: string } | null {
  if (resolved !== undefined) return resolved;

  const rawUrl = URL_NAMES.map(envValue).find(Boolean);
  const authToken = TOKEN_NAMES.map(envValue).find(Boolean);
  if (!rawUrl || !authToken) {
    resolved = null;
    return resolved;
  }

  // The Worker runtime has no raw TCP sockets, so always use the HTTP(S)
  // endpoint — libsql:// and ws(s):// URLs map to the same host over HTTPS.
  const url = rawUrl.replace(/^libsql:\/\//, "https://").replace(/^wss?:\/\//, "https://");
  resolved = { url, authToken };
  return resolved;
}

/** The activity connection, or null when only one database is configured. */
export function getActivityTurso(): Client | null {
  if (cached) return cached;
  const credentials = activityCredentials();
  if (!credentials) return null;
  cached = createClient(credentials);
  return cached;
}
