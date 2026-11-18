// Live DNS lookups, so the console reports what the internet actually says
// instead of what we typed. Server only.

import { resolve4, resolve6, resolveCname } from "node:dns/promises";
import { asDnsStatus, type DnsStatus } from "./domain-status";

export type DnsLookup = {
  status: DnsStatus;
  /** What the record actually points at, for the "found" column. */
  found: string | null;
  target: string;
};

function bare(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

/**
 * Walk the hostname's parent chain looking for a CNAME (portal.church.ph →
 * church.ph), the way a DNS provider resolves it. Anything that already
 * resolves to our edge target counts as verified.
 */
export async function checkCname(hostname: string, target: string): Promise<DnsLookup> {
  const host = bare(hostname);
  const wanted = bare(target);
  if (!host) return { status: "unconfigured", found: null, target: wanted };

  let current = host;
  let found: string | null = null;

  for (let depth = 0; depth < 4; depth += 1) {
    try {
      const records = await resolveCname(current);
      const first = records[0] ? bare(records[0]) : null;
      if (!first) break;
      found = first;
      if (first === wanted || first.startsWith(wanted)) {
        return { status: "verified", found: first, target: wanted };
      }
      current = first;
    } catch {
      // Not a CNAME (or NXDOMAIN): check whether it lands on the edge anyway.
      try {
        const addresses = await resolve4(current).catch(() => [] as string[]);
        const v6 = await resolve6(current).catch(() => [] as string[]);
        if (found === null && addresses.length + v6.length === 0) {
          return { status: "pending", found: null, target: wanted };
        }
        if (found === null) {
          found = addresses[0] ?? v6[0] ?? null;
        }
      } catch {
        return { status: "pending", found: null, target: wanted };
      }
      break;
    }
  }

  return { status: found ? "failed" : "pending", found, target: wanted };
}

/** Does a host (usually the free subdomain) resolve to anything at all? */
export async function hostResolves(hostname: string): Promise<DnsStatus> {
  const host = bare(hostname);
  if (!host) return "unconfigured";
  try {
    const v4 = await resolve4(host);
    if (v4.length > 0) return "verified";
  } catch {
    /* try v6 */
  }
  try {
    const v6 = await resolve6(host);
    if (v6.length > 0) return "verified";
  } catch {
    return "unconfigured";
  }
  return "verified";
}
