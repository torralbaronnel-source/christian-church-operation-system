// Force the registry to republish coss.life's delegation.
//
// The registrar stores the right pair (lamar + rachel) but the registry keeps
// publishing an old mix that includes salvador.ns.porkbun.com, and that server
// answers NXDOMAIN - so a lookup landing on it fails outright.
//
// The registrar API only re-pushes when the record really changes, and it
// normalises the order, so the only honest way to move it is a different set.
// Step 1 publishes a single Cloudflare server (lamar serves the zone, so the
// site keeps resolving), step 2 restores the full pair.
//
//   node scripts/force-ns-republish.mjs

import { execFileSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";

const env = fs.readFileSync(".env.txt", "utf8").split(/\r?\n/);
const get = (name) => {
  const line = env.find((l) => l.startsWith(name + "="));
  return line ? line.slice(name.length + 1).trim().replace(/^['"]|['"]$/g, "") : "";
};
const creds = { apikey: get("PORKBUN_API_KEY"), secretapikey: get("PORKBUN_SECRET_KEY") };
const DOMAIN = "coss.life";
const FULL = ["lamar.ns.cloudflare.com", "rachel.ns.cloudflare.com"];
const ONLY = ["lamar.ns.cloudflare.com"];

async function porkbun(path, body = {}) {
  const res = await fetch(`https://api.porkbun.com/api/json/v3${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...creds, ...body }),
  });
  return res.json();
}

async function registryNs() {
  const tldName = (await dns.resolveNs("life"))[0];
  const tldIp = (await dns.resolve4(tldName))[0];
  const raw = execFileSync("nslookup", ["-type=ns", DOMAIN, tldIp], { encoding: "utf8", timeout: 8000 });
  return [...raw.matchAll(/nameserver\s*=\s*([^\s]+)/gi)]
    .map((m) => m[1].toLowerCase().replace(/\.$/, ""))
    .sort();
}

const same = (a, b) => a.length === b.length && a.every((n, i) => n === [...b].sort()[i]);

async function waitFor(target, label, rounds = 6) {
  for (let i = 1; i <= rounds; i += 1) {
    await new Promise((r) => setTimeout(r, 20000));
    const now = await registryNs();
    console.log(`  ${label} check ${i}: ${now.join(", ")}${same(now, target) ? "   <- done" : ""}`);
    if (same(now, target)) return true;
  }
  return false;
}

async function proveSiteWorks() {
  try {
    const { execFileSync: run } = await import("node:child_process");
    const out = run("nslookup", ["yesteam.coss.life", "1.1.1.1"], { encoding: "utf8", timeout: 10000 });
    const addrs = [...out.matchAll(/Address:\s*([0-9.]+)\s*$/gim)].map((m) => m[1]);
    return addrs.filter((a) => !a.startsWith("1.1.1.1")).join(", ") || "(no address)";
  } catch (error) {
    return `(lookup failed: ${String(error.message).split("\n")[0]})`;
  }
}

console.log("Step 1 - publish a single Cloudflare server so the record really changes");
console.log("  ->", JSON.stringify(await porkbun(`/domain/updateNs/${DOMAIN}`, { ns: ONLY })));
const step1 = await waitFor(ONLY, "short set");
console.log("  yesteam.coss.life:", await proveSiteWorks());

console.log("\nStep 2 - restore the full pair");
console.log("  ->", JSON.stringify(await porkbun(`/domain/updateNs/${DOMAIN}`, { ns: FULL })));
const step2 = await waitFor(FULL, "full pair");
console.log("  yesteam.coss.life:", await proveSiteWorks());
console.log("  stored at Porkbun:", JSON.stringify((await porkbun(`/domain/getNs/${DOMAIN}`)).ns ?? null));

if (!step1 || !step2) {
  console.log("\nThe registry is still lagging. Porkbun support can force the published delegation.");
  process.exit(2);
}
console.log("\nOK  the registry now publishes exactly lamar and rachel.");
