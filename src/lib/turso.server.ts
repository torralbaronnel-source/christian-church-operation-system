import { createClient, type Client } from "@libsql/client";

// Server-only Turso client. Never import this from route/component files —
// call it from *.functions.ts handlers instead.
let cached: Client | undefined;

export function getTurso(): Client {
  if (cached) return cached;

  // Accept both the legacy names and the ones used in .env.txt.
  // Values copied from a .env file often keep their surrounding quotes, so trim them.
  const envValue = (name: string) => {
    const raw = process.env[name];
    if (!raw) return undefined;
    return raw.trim().replace(/"/g, "").replace(/'/g, "") || undefined;
  };
  const rawUrl = envValue("URL_DATABASE") ?? envValue("TURSO_DATABASE_URL");
  const authToken = envValue("TORSO_DATABASE_TOKEN") ?? envValue("TURSO_AUTH_TOKEN");
  if (!rawUrl || !authToken) {
    throw new Error("Turso credentials are not configured (URL_DATABASE / TORSO_DATABASE_TOKEN).");
  }

  // The Worker runtime has no raw TCP sockets, so always use the HTTP(S)
  // endpoint — libsql:// and ws(s):// URLs map to the same host over HTTPS.
  const url = rawUrl.replace(/^libsql:\/\//, "https://").replace(/^wss?:\/\//, "https://");

  cached = createClient({ url, authToken });
  return cached;
}
