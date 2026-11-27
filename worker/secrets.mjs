// Binds the settings the API reads as encrypted secrets on ccos-api.
import { accountId, credential, envSettings } from "./cf.mjs";

const token = credential();
const account = await accountId(token);
const env = envSettings();

// Legacy aliases are filled from their modern equivalents so no value is lost.
const names = [
  "URL_DATABASE", "TORSO_DATABASE_TOKEN",
  "CCOS_SESSION_SECRET",
  "WORKOS_API_KEY", "WORKOS_CLIENT_ID",
  "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_ENDPOINT", "R2_PUBLIC_URL",
  "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_EDGE_TARGET",
  "PLATFORM_DOMAIN",
  // Database 2 — the activity store (audit trail, scan trail, privacy read log).
  // The API accepts both spellings; TURSO2_* are the names in .env.txt.
  "TURSO2_DATABASE_URL", "TURSO2_AUTH_TOKEN",
  // Monitoring: without a DSN the SDK stays switched off and errors are only logged.
  "SENTRY_DSN",
];
const fallback = { URL_DATABASE: "TURSO_DATABASE_URL", TORSO_DATABASE_TOKEN: "TURSO_AUTH_TOKEN" };

const missing = [];
let bound = 0;
for (const name of names) {
  const value = env[name] ?? (fallback[name] ? env[fallback[name]] : undefined);
  if (!value) {
    missing.push(name);
    continue;
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/ccos-api/secrets`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name, type: "secret_text", text: value }),
    },
  );
  const body = await response.json().catch(() => ({}));
  if (body.success) bound += 1;
  else throw new Error(`Binding ${name} failed (${response.status}): ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
}

console.log(`bound ${bound} secrets`);
if (missing.length) console.log(`not in .env.txt, so not bound: ${missing.join(", ")}`);
