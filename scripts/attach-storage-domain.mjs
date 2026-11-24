// Attach a permanent domain to the R2 bucket that holds uploaded files.
//
// Uploaded photos are served from the bucket's public address, so that address
// should sit on the platform domain rather than a legacy one. This script adds
// the custom domain, waits for its certificate, and re-checks:
//
//   node scripts/attach-storage-domain.mjs            # add and verify
//   node scripts/attach-storage-domain.mjs --check     # only report
//
// It reads the Cloudflare CLI's own credentials, so nothing is copied by hand.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const checkOnly = process.argv.includes("--check");
const BUCKET = "ccos-storage";
const HOST = "files.coss.life";
const ZONE_NAME = "coss.life";

function readCredentials() {
  const cliConfig = path.join(os.homedir(), "AppData", "Roaming", "xdg.config", "cloudflare", "config", "default.json");
  if (!fs.existsSync(cliConfig)) throw new Error(`No Cloudflare CLI credentials at ${cliConfig}. Run: cf auth`);
  const cfg = JSON.parse(fs.readFileSync(cliConfig, "utf8"));
  const token = cfg.oauth_token ?? cfg.token ?? cfg.access_token;
  if (!token) throw new Error("The Cloudflare CLI is signed in but holds no token.");
  return { token };
}

const { token } = readCredentials();
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

async function cf(pathname, method = "GET", body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: json.success, json };
}

const zones = await cf(`/zones?name=${ZONE_NAME}`);
const zone = (zones.json.result ?? [])[0];
if (!zone) throw new Error(`${ZONE_NAME} is not on this Cloudflare account.`);
const accountId = zone.account.id;

const base = `/accounts/${accountId}/r2/buckets/${BUCKET}/domains/custom`;

async function list() {
  const res = await cf(base);
  return res.json.result?.domains ?? [];
}

const existing = await list();
const found = existing.find((d) => d.domain === HOST);

if (found) {
  console.log(`OK   ${HOST} is already attached (ssl: ${found.status?.ssl}, ownership: ${found.status?.ownership})`);
} else if (checkOnly) {
  console.log(`FIX  ${HOST} is not attached to ${BUCKET}`);
} else {
  const created = await cf(base, "POST", { domain: HOST, zoneId: zone.id, minTLS: "1.2", enabled: true });
  if (!created.ok) {
    console.log(`FAIL could not attach ${HOST}: ${JSON.stringify(created.json.errors ?? created.json)}`);
    process.exit(1);
  }
  console.log(`OK   attached ${HOST} to ${BUCKET} (waiting for the certificate)`);
}

// The domain answers only once its certificate is live, so poll briefly.
let state = null;
for (let attempt = 0; attempt < 20; attempt += 1) {
  state = (await list()).find((d) => d.domain === HOST);
  if (state?.status?.ssl === "active" && state?.status?.ownership === "active") break;
  await new Promise((resolve) => setTimeout(resolve, 3000));
}

if (!state) {
  console.log(`FAIL ${HOST} is not listed after the attempt`);
  process.exit(1);
}

const ready = state.status?.ssl === "active" && state.status?.ownership === "active";
console.log(`${ready ? "OK  " : "WAIT"} ${HOST} ssl=${state.status?.ssl} ownership=${state.status?.ownership} minTLS=${state.minTLS}`);

// Prove a browser can actually fetch an object through the new address.
const probe = await fetch(`https://${HOST}/`, { method: "GET" }).catch((error) => ({ status: 0, error }));
const reachable = probe.status === 404 || probe.status === 200;
console.log(`${reachable ? "OK  " : "WAIT"} https://${HOST}/ answers ${probe.status || probe.error?.message || "no response"}`);

if (!ready) process.exit(1);
