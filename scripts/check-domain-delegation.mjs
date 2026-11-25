// Check that the domain's delegation matches what Cloudflare assigned.
//
// A zone can look perfect in the Cloudflare dashboard and still fail for users:
// if the registrar still lists one of the old nameservers beside Cloudflare's,
// every lookup that happens to pick the old server gets "no such name". That is
// invisible from inside Cloudflare, so this script asks the registry itself.
//
//   node scripts/check-domain-delegation.mjs
//
// Read-only: it changes nothing.

import { execFileSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DOMAIN = "coss.life";

function cloudflareToken() {
  const cfgPath = path.join(
    os.homedir(),
    "AppData",
    "Roaming",
    "xdg.config",
    "cloudflare",
    "config",
    "default.json",
  );
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  return cfg.oauth_token ?? cfg.token ?? cfg.access_token;
}

// What Cloudflare says the domain must use.
const res = await fetch(
  `https://api.cloudflare.com/client/v4/zones?name=${DOMAIN}`,
  { headers: { Authorization: `Bearer ${cloudflareToken()}` } },
);
const zone = ((await res.json()).result ?? [])[0];
if (!zone) {
  console.log(`${DOMAIN} is not a zone on this Cloudflare account.`);
  process.exit(1);
}
const assigned = (zone.name_servers ?? []).map((n) => n.toLowerCase()).sort();

// What the registry actually publishes: ask a .life server non-recursively.
const tldName = (await dns.resolveNs("life"))[0];
const tldIp = (await dns.resolve4(tldName))[0];
const raw = execFileSync("nslookup", ["-type=ns", DOMAIN, tldIp], { encoding: "utf8" });
const delegated = [...raw.matchAll(/nameserver\s*=\s*([^\s]+)/gi)]
  .map((m) => m[1].toLowerCase().replace(/\.$/, ""))
  .sort();

console.log(`zone status      ${zone.status}`);
console.log(`Cloudflare says  ${assigned.join(", ")}`);
console.log(`registry says    ${delegated.join(", ")}`);

const missing = assigned.filter((n) => !delegated.includes(n));
const stray = delegated.filter((n) => !assigned.includes(n));

if (missing.length === 0 && stray.length === 0) {
  console.log("\nOK  the registry lists exactly Cloudflare's nameservers.");
  process.exit(0);
}

console.log("\nMISMATCH - lookups that land on a stray server get the wrong answer.");
if (missing.length) console.log(`  missing at registrar: ${missing.join(", ")}`);
if (stray.length) console.log(`  still listed, should go: ${stray.join(", ")}`);
console.log(
  `\nFix: at the registrar, set the nameservers to exactly:\n  ${assigned.join("\n  ")}`,
);
process.exit(2);
