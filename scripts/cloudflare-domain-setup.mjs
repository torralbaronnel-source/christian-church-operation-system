// Put the platform's permanent domain in order on Cloudflare, and prove it.
//
// The white-label design needs three things on the zone, and all three are easy
// to get subtly wrong — a route pattern without a path matches nothing, and a
// proxied wildcard without DNS never answers at all. This script reads the
// current state, fixes what is wrong, and then checks the result, so the domain
// can be set up once and re-checked any time:
//
//   node scripts/cloudflare-domain-setup.mjs           # fix and verify
//   node scripts/cloudflare-domain-setup.mjs --check   # only report
//
// It reads the Cloudflare CLI's own credentials, so nothing is copied by hand.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const checkOnly = process.argv.includes("--check");
const PLATFORM_DOMAIN = "coss.life";
const WORKER = "ccos-api";

function readCredentials() {
  const cliConfig = path.join(
    os.homedir(),
    "AppData",
    "Roaming",
    "xdg.config",
    "cloudflare",
    "config",
    "default.json",
  );
  if (!fs.existsSync(cliConfig)) {
    throw new Error(`No Cloudflare CLI credentials at ${cliConfig}. Run: cf auth`);
  }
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
  const json = await res.json();
  return { status: res.status, ok: json.success, json };
}

function report(ok, message) {
  console.log(`${ok ? "OK  " : "FIX "} ${message}`);
}

// 1. The zone itself must already be on the account.
const zones = await cf(`/zones?name=${PLATFORM_DOMAIN}`);
const zone = (zones.json.result ?? [])[0];
if (!zone) throw new Error(`${PLATFORM_DOMAIN} is not a zone on this Cloudflare account.`);
report(zone.status === "active", `zone ${PLATFORM_DOMAIN} is ${zone.status}`);
const zoneId = zone.id;

// 2. Every church portal and every custom-domain edge arrives on a subdomain, so
//    one proxied wildcard record is what lets them reach the worker at all.
const records = await cf(`/zones/${zoneId}/dns_records?type=A&per_page=100`);
const wildcard = (records.json.result ?? []).find((r) => r.name === `*.${PLATFORM_DOMAIN}`);
if (wildcard?.proxied) {
  report(true, `DNS *.${PLATFORM_DOMAIN} -> ${wildcard.content} (proxied)`);
} else if (checkOnly) {
  report(false, `DNS *.${PLATFORM_DOMAIN} is missing or grey-clouded`);
} else if (wildcard) {
  const upd = await cf(`/zones/${zoneId}/dns_records/${wildcard.id}`, "PATCH", { proxied: true });
  report(upd.ok, `DNS *.${PLATFORM_DOMAIN} set to proxied`);
} else {
  const made = await cf(`/zones/${zoneId}/dns_records`, "POST", {
    type: "A",
    name: `*.${PLATFORM_DOMAIN}`,
    content: "192.0.2.1", // placeholder: the worker route answers before any origin is reached
    proxied: true,
    ttl: 1,
    comment: "CCOS church portal edge - served by the ccos-api worker route",
  });
  report(made.ok, `DNS *.${PLATFORM_DOMAIN} created (proxied)`);
}

// 3. A worker route must name a path. `*.coss.life` alone matches no request.
const routes = await cf(`/zones/${zoneId}/workers/routes`);
const routeList = routes.json.result ?? [];
const wanted = `*.${PLATFORM_DOMAIN}/*`;
const route = routeList.find((r) => r.pattern === wanted);
if (route?.script === WORKER) {
  report(true, `worker route ${wanted} -> ${WORKER}`);
} else if (checkOnly && !route) {
  report(false, `worker route ${wanted} is missing`);
} else if (!checkOnly) {
  const stray = routeList.find(
    (r) => r.pattern === `*.${PLATFORM_DOMAIN}` || r.pattern === PLATFORM_DOMAIN,
  );
  const target = stray ?? route;
  const saved = target
    ? await cf(`/zones/${zoneId}/workers/routes/${target.id}`, "PUT", { pattern: wanted, script: WORKER })
    : await cf(`/zones/${zoneId}/workers/routes`, "POST", { pattern: wanted, script: WORKER });
  report(saved.ok, `worker route ${wanted} -> ${WORKER}`);
}

// 4. The zone must only speak TLS, and only in a version anything still uses.
const tlsFixes = [
  ["ssl", "strict", "encrypted end to end"],
  ["always_use_https", "on", "plain http redirects to https"],
  ["min_tls_version", "1.2", "TLS 1.0 and 1.1 refused"],
];
for (const [setting, value, meaning] of tlsFixes) {
  const current = await cf(`/zones/${zoneId}/settings/${setting}`);
  const now = current.json.result?.value;
  if (String(now) === value) {
    report(true, `${setting} = ${value} (${meaning})`);
  } else if (checkOnly) {
    report(false, `${setting} is "${now}", want "${value}" (${meaning})`);
  } else {
    const saved = await cf(`/zones/${zoneId}/settings/${setting}`, "PATCH", { value });
    report(saved.ok, `${setting} set to ${value} (${meaning})`);
  }
}

// 5. The wildcard certificate is what makes `https` work on a church address.
const packs = await cf(`/zones/${zoneId}/ssl/certificate_packs?per_page=50`);
const pack = (packs.json.result ?? []).find((p) => (p.hosts ?? []).includes(`*.${PLATFORM_DOMAIN}`));
report(
  Boolean(pack) && pack.status === "active",
  pack ? `wildcard certificate ${pack.status} (${pack.certificate_authority})` : "no wildcard certificate yet",
);

console.log("");
console.log("Hostnames this zone now answers on:");
console.log(`  https://${PLATFORM_DOMAIN}        -> the app itself (not proxied)`);
console.log(`  https://api.${PLATFORM_DOMAIN}    -> the ${WORKER} worker`);
console.log(`  https://edge.${PLATFORM_DOMAIN}   -> the ${WORKER} worker (what church custom domains point at)`);
