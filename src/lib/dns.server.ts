// Live DNS lookups, so the console reports what the internet actually says
// instead of what we typed. Server only.

import { resolve4, resolve6, resolveCname } from "node:dns/promises";
import { asDnsStatus, type DnsStatus, type HttpsProbe } from "./domain-status";

export type { HttpsProbe } from "./domain-status";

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

/**
 * Try the domain over HTTPS and report what the internet got back. Values are
 * only yes/no facts — the console turns them into a sentence.
 *
 * Cloudflare answers a proxied/blocked record with a plain HTML page (Error
 * 1000), which is why the body is checked when the status is unhappy.
 */
export async function probeHttps(hostname: string, timeoutMs = 8000): Promise<HttpsProbe> {
  const host = bare(hostname);
  if (!host) {
    return { reached: false, status: null, ssl: false, blocked: false, detail: "No domain saved yet." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`https://${host}/`, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: { "user-agent": "CCOS-DomainCheck/1.0" },
    });
    const text = await response.text().catch(() => "");
    const blocked = response.status === 403 || (response.status === 404 && text.includes("error code: 1000")) || text.includes("Error 1000");
    return {
      reached: true,
      status: response.status,
      ssl: true,
      blocked,
      detail: blocked
        ? "Cloudflare refused the hostname (Error 1000) — the record is proxied."
        : `HTTPS answered ${response.status}.`,
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    const aborted = name === "AbortError" || name === "TimeoutError";
    return {
      reached: false,
      status: null,
      ssl: false,
      blocked: false,
      detail: aborted
        ? "No answer over HTTPS within 8 seconds — DNS may not be pointing yet."
        : "HTTPS could not connect — no certificate or no route to the host.",
    };
  } finally {
    clearTimeout(timer);
  }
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
