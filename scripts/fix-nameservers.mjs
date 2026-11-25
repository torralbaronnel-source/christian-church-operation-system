// Re-save coss.life's nameservers at the registrar (Porkbun), then verify.
//
// The zone can look perfect in Cloudflare while users still fail: the registry
// must publish BOTH of Cloudflare's nameservers. If the published set still
// lists an old server, every lookup that lands on it gets "no such name", so a
// church site like yesteam.coss.life fails half the time and works the rest.
//
// Cloudflare cannot change this - only the registrar can - so this script calls
// the registrar's own API with the two nameservers Cloudflare assigned.
//
//   node scripts/fix-nameservers.mjs            # re-save, then verify
//   node scripts/fix-nameservers.mjs --check    # only report
//
// It reads the keys from .env.txt and never prints them:
//   PORKBUN_API_KEY=pk1_...
//   PORKBUN_SECRET_KEY=sk1_...

import { execFileSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const checkOnly = process.argv.includes("--check");
const DOMAIN = "coss.life";
const PORKBUN_API = `https://api.porkbun.com/api/json/v3/domain/updateNs/${DOMAIN}`;

function envFromFile(name) {
  if (!fs.existsSync(".env.txt")) return "";
  const text = fs.readFileSync(".env.txt", "utf8");
  const line = text.split(/\r?\n/).find((row) => row.startsWith(`${name}=`));
  return (line ?? "").slice(name.length + 1).trim().replace(/^['"]|['"]$/g, "");
}

function cloudflareToken() {
  const file = path.join(
    os.homedir(),
    "AppData",
    "Roaming",
    "xdg.config",
    "cloudflare",
    "config",
    "default.json",
  );
  if (!fs.existsSync(file)) return "";
  const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  return cfg.oauth_token ?? cfg.token ?? cfg.access_token ?? "";
}

/** The nameservers Cloudflare says this zone must use. */
async function cloudflareNameservers() {
  const token = cloudflareToken();
  if (!token) return [];
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/zones?name=${DOMAIN}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const zone = ((await res.json()).result ?? [])[0];
  return (zone?.name_servers ?? []).map((n) => n.toLowerCase()).sort();
}

/** Ask a registry (.life) server non-recursively, so no cache is involved. */
async function publishedNameservers() {
  const tldName = (await dns.resolveNs("life"))[0];
  const tldIp = (await dns.resolve4(tldName))[0];
  const raw = execFileSync("nslookup", ["-type=ns", DOMAIN, tldIp], {
    encoding: "utf8",
  });
  return [...raw.matchAll(/nameserver\s*=\s*([^\s]+)/gi)]
    .map((m) => m[1].toLowerCase().replace(/\.$/, ""))
    .sort();
}

const wanted = await cloudflareNameservers();
if (wanted.length === 0) {
  console.log("Could not read the zone from Cloudflare. Run `cf whoami` first.");
  process.exit(1);
}

console.log(`Cloudflare assigned: ${wanted.join(", ")}`);
const before = await publishedNameservers();
console.log(`registry publishes:  ${before.join(", ") || "(nothing)"}`);

const alreadyRight =
  before.length === wanted.length && before.every((n, i) => n === wanted[i]);

if (alreadyRight) {
  console.log("\nOK  the registry publishes exactly Cloudflare's nameservers.");
  process.exit(0);
}

if (checkOnly) {
  console.log("\nMISMATCH - run without --check to re-save at the registrar.");
  process.exit(2);
}

const apiKey = envFromFile("PORKBUN_API_KEY");
const secretKey = envFromFile("PORKBUN_SECRET_KEY");
if (!apiKey || !secretKey) {
  console.log(
    "\nNo Porkbun keys found. Add these two lines to .env.txt (not committed):\n" +
      "  PORKBUN_API_KEY=pk1_...\n" +
      "  PORKBUN_SECRET_KEY=sk1_...\n" +
      "or set the nameservers by hand in the Porkbun panel to:\n" +
      wanted.map((n) => `  ${n}`).join("\n"),
  );
  process.exit(1);
}

console.log("\nRe-saving the nameservers at Porkbun...");
const res = await fetch(PORKBUN_API, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    apikey: apiKey,
    secretapikey: secretKey,
    ns: wanted,
  }),
});
const answer = await res.json().catch(() => ({}));
if (answer.status !== "SUCCESS") {
  console.log(`Porkbun refused: ${answer.message ?? res.status}. Nothing changed.`);
  process.exit(1);
}
console.log("Porkbun accepted the change.");

// The registry republishes within a minute or two; poll briefly rather than lie.
for (let attempt = 1; attempt <= 6; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 20000));
  const now = await publishedNameservers();
  const ok = now.length === wanted.length && now.every((n, i) => n === wanted[i]);
  console.log(`  check ${attempt}: ${now.join(", ")}${ok ? "  <- fixed" : ""}`);
  if (ok) {
    console.log("\nOK  the registry now publishes exactly Cloudflare's nameservers.");
    console.log("Old answers already cached elsewhere fade within 30 minutes.");
    process.exit(0);
  }
}

console.log(
  "\nPorkbun accepted it, but the registry has not republished yet. " +
    "Run this again in a few minutes to confirm.",
);
process.exit(2);
