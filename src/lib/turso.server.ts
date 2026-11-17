import { createClient, type Client } from "@libsql/client";

// Server-only Turso client. Never import this from route/component files —
// call it from *.functions.ts handlers instead.
let cached: Client | undefined;

export function getTurso(): Client {
  if (cached) return cached;

  const rawUrl = process.env["URL_DATABASE"];
  const authToken = process.env["TORSO_DATABASE_TOKEN"];
  if (!rawUrl || !authToken) {
    throw new Error("Turso credentials are not configured (URL_DATABASE / TORSO_DATABASE_TOKEN).");
  }

  // The Worker runtime has no raw TCP sockets, so always use the HTTP(S)
  // endpoint — libsql:// and ws(s):// URLs map to the same host over HTTPS.
  const url = rawUrl.replace(/^libsql:\/\//, "https://").replace(/^wss?:\/\//, "https://");

  cached = createClient({ url, authToken });
  return cached;
}
