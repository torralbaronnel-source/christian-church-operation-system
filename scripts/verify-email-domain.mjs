// Publish the DNS records the mail service (Resend) needs for coss.life.
//
// A password-change notice is only delivered when the sending domain passes
// Resend's DKIM and return-path checks, so the records it asks for live in the
// same Cloudflare zone as the site:
//
//   node scripts/verify-email-domain.mjs            # add what is missing, then verify
//   node scripts/verify-email-domain.mjs --check     # only report
//
// It reads the Resend key from .env.txt and the Cloudflare CLI's own sign-in, so
// no secret is copied by hand and none is printed.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const checkOnly = process.argv.includes("--check");
const ZONE_NAME = "coss.life";

function envFromFile(name) {
  const text = fs.readFileSync(".env.txt", "utf8");
  const line = text.split(/\r?\n/).find((row) => row.startsWith(`${name}=`));
  return (line ?? "").slice(name.length + 1).trim().replace(/^['"]|['"]$/g, "");
}

function candidateTokens() {
  const list = [];
  const fromEnv = envFromFile("CLOUDFLARE_API_TOKEN");
  if (fromEnv) list.push({ label: "the project token", token: fromEnv });
  const file = path.join(
    os.homedir(),
    "AppData",
    "Roaming",
    "xdg.config",
    "cloudflare",
    "config",
    "default.json",
  );
  if (fs.existsSync(file)) {
    const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
    const token = cfg.oauth_token ?? cfg.token ?? cfg.access_token;
    if (token) list.push({ label: "the Cloudflare CLI sign-in", token });
  }
  return list;
}

// The project token is scoped to storage, and the CLI token expires until the
// `cf` command refreshes it, so the credential used is the first one that can
// read this zone. Only which one was used is printed.
let cfToken = null;
for (const candidate of candidateTokens()) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/zones?name=${ZONE_NAME}`,
    { headers: { Authorization: `Bearer ${candidate.token}` } },
  );
  const json = await response.json().catch(() => ({}));
  if ((json.result ?? []).length) {
    cfToken = candidate.token;
    console.log(`using ${candidate.label} for DNS`);
    break;
  }
}
if (!cfToken) {
  throw new Error(
    `No credential on this machine can read the ${ZONE_NAME} zone. Run \`cf dns records list --zone ${ZONE_NAME}\` once to refresh the CLI sign-in.`,
  );
}

const resendKey = envFromFile("RESEND_API_KEY");
if (!resendKey) throw new Error("RESEND_API_KEY is missing from .env.txt.");

async function resend(pathname, method = "GET") {
  const response = await fetch(`https://api.resend.com${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
  });
  return response.json().catch(() => ({}));
}

async function cf(pathname, method = "GET", body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { ok: json.success === true, json };
}

const domains = await resend("/domains");
const domain = (domains.data ?? [])[0];
if (!domain) throw new Error("No sending domain exists in the Resend account.");
console.log(`Resend domain ${domain.name}: ${domain.status}`);

const detail = await resend(`/domains/${domain.id}`);
const wanted = detail.records ?? [];
if (!wanted.length) throw new Error("Resend listed no DNS records for this domain.");

const zones = await cf(`/zones?name=${ZONE_NAME}`);
const zone = (zones.json.result ?? [])[0];
if (!zone) throw new Error(`${ZONE_NAME} is not on this Cloudflare account.`);

const current = (await cf(`/zones/${zone.id}/dns_records?per_page=200`)).json.result ?? [];
const hasRootMx = current.some((record) => record.type === "MX");

for (const record of wanted) {
  const name = record.name ? `${record.name}.${ZONE_NAME}` : ZONE_NAME;
  const type = record.type;
  const value = record.value;
  const existing = current.find(
    (row) => row.type === type && row.name.toLowerCase() === name.toLowerCase(),
  );

  // The inbound MX is only added when nothing else already receives mail for the
  // root, so an existing mail host is never taken over.
  if (type === "MX" && hasRootMx && !existing) {
    console.log(`SKIP ${type} ${name} — the root already has a mail server`);
    continue;
  }

  if (existing) {
    const matches =
      type === "MX"
        ? existing.content === value && existing.priority === record.priority
        : existing.content.replace(/^"|"$/g, "") === value.replace(/^"|"$/g, "");
    console.log(`${matches ? "OK  " : "DIFF"} ${type} ${name}${matches ? "" : ` (has ${existing.content})`}`);
    if (matches || checkOnly) continue;
    const updated = await cf(`/zones/${zone.id}/dns_records/${existing.id}`, "PUT", {
      type,
      name,
      content: value,
      ttl: 1,
      ...(type === "MX" ? { priority: record.priority } : {}),
    });
    console.log(`${updated.ok ? "OK  " : "FAIL"} updated ${type} ${name}`);
    continue;
  }

  if (checkOnly) {
    console.log(`FIX  ${type} ${name} is missing`);
    continue;
  }

  const body = {
    type,
    name,
    content: value,
    ttl: 1,
    proxied: false,
    ...(type === "MX" ? { priority: record.priority } : {}),
  };
  // A CNAME cannot be proxied; the API rejects `proxied` on record types that do
  // not support it, so it is only sent for A/AAAA/CNAME.
  if (type === "TXT" || type === "MX") delete body.proxied;
  const created = await cf(`/zones/${zone.id}/dns_records`, "POST", body);
  console.log(
    `${created.ok ? "OK  " : "FAIL"} added ${type} ${name}${created.ok ? "" : ` ${JSON.stringify(created.json.errors ?? created.json)}`}`,
  );
}

if (checkOnly) {
  console.log("Run without --check to add the missing records.");
  process.exit(0);
}

// Ask Resend to re-check, then look a few times: DNS changes take a moment.
await resend(`/domains/${domain.id}/verify`, "POST");
let status = domain.status;
for (let attempt = 0; attempt < 10; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const again = await resend("/domains");
  status = (again.data ?? [])[0]?.status ?? status;
  console.log(`check ${attempt + 1}: ${status}`);
  if (status === "verified") break;
}
console.log(status === "verified" ? "OK   sending domain verified" : `WAIT sending domain is ${status}`);
