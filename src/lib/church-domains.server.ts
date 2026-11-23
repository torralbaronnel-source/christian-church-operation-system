// Server-only: the automatic custom-domain lifecycle for a church.
//
// The church's own domain goes through the same path a big SaaS product uses:
//   1. the domain is saved on the church row;
//   2. the edge provider is asked to accept that hostname;
//   3. the provider validates the DNS record and issues the certificate itself;
//   4. the console reads the result back and stores it.
//
// Nothing here needs the church to upload a certificate, and nothing here asks
// a human to press "issue SSL" — a re-check is all that is ever needed, and the
// provider keeps retrying on its own.

import { eq } from "drizzle-orm";
import { getDb } from "./db.server";
import { churches } from "./schema";
import { checkCname, probeHttps, type HttpsProbe } from "./dns.server";
import { createHostname, deleteHostname, edgeConfig, getHostname, refreshHostname } from "./cloudflare.server";
import { asDnsStatus, asSslStatus, type DomainMode } from "./domain-status";
import { listChurchAdmins, toChurchRecord, type ChurchResult } from "./churches.server";

export type DomainReport = {
  mode: DomainMode;
  edgeTarget: string;
  hostname: string | null;
  dnsStatus: string;
  sslStatus: string;
  found: string | null;
  /** What HTTPS on the church's own domain actually answered. */
  https: HttpsProbe | null;
  note?: string | undefined;
};

type Row = typeof churches.$inferSelect;

function cleanHost(value: string | null): string | null {
  const bare = (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.$/, "");
  return bare || null;
}

async function readRow(id: string): Promise<Row | null> {
  const db = await getDb();
  const [row] = await db.select().from(churches).where(eq(churches.id, id)).limit(1);
  return row ?? null;
}

async function saveState(
  id: string,
  patch: Partial<typeof churches.$inferInsert>,
): Promise<Row | null> {
  const db = await getDb();
  await db.update(churches).set(patch).where(eq(churches.id, id));
  return readRow(id);
}

async function asResult(row: Row | null): Promise<ChurchResult> {
  if (!row) return { ok: false, error: "That church no longer exists." };
  const admins = await listChurchAdmins(row.id);
  return { ok: true, church: toChurchRecord(row, admins) };
}

const TTL_OK = new Set(["verified", "active"]);

/**
 * Save the church's own domain and start the automatic setup.
 *
 * Clearing the domain also removes the hostname at the edge, so a church that
 * leaves does not keep a live certificate.
 */
export async function saveChurchDomain(id: string, hostname: string | null): Promise<ChurchResult> {
  try {
    const row = await readRow(id);
    if (!row) return { ok: false, error: "That church no longer exists." };

    const next = cleanHost(hostname);
    if (next === null) {
      if (row.hostnameId) await deleteHostname(row.hostnameId);
      const cleared = await saveState(id, {
        customDomain: null,
        hostnameId: null,
        domainProvider: null,
        dnsStatus: "unconfigured",
        sslStatus: "none",
        domainVerifiedAt: null,
      });
      return asResult(cleared);
    }

    if (next === (row.customDomain ?? "")) {
      return checkChurchDomain(id);
    }

    // A different domain replaces the old one at the edge.
    if (row.hostnameId && row.customDomain && row.customDomain !== next) {
      await deleteHostname(row.hostnameId);
    }

    const created = edgeConfig().enabled ? await createHostname(next) : { ok: false as const, error: "" };
    if (created.ok) {
      const saved = await saveState(id, {
        customDomain: next,
        domainProvider: "cloudflare-saas",
        hostnameId: created.data.id,
        dnsStatus: created.data.dnsStatus,
        sslStatus: created.data.sslStatus,
      });
      return asResult(saved);
    }

    // No edge credentials, or the edge refused: the domain is still saved so the
    // church can publish the record, and the live check reports what it finds.
    const lookup = await checkCname(next, edgeConfig().edgeTarget);
    const saved = await saveState(id, {
      customDomain: next,
      domainProvider: edgeConfig().enabled ? "cloudflare-saas" : "manual",
      hostnameId: null,
      dnsStatus: lookup.status,
      sslStatus: "none",
    });
    const result = await asResult(saved);
    const note = created.error ? `Domain saved, but the edge did not accept it: ${created.error}` : undefined;
    return result.ok && note ? { ...result, warning: note } : result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("UNIQUE") && message.includes("custom_domain")) {
      return { ok: false, error: "That domain is already attached to another church." };
    }
    return { ok: false, error: "Could not save the domain. Try again." };
  }
}

/**
 * Re-check a church's domain: ask the provider for its current verdict, ask
 * DNS directly, and store whatever is now true. This is the only button a
 * developer ever needs — the provider keeps working between presses.
 */
export async function checkChurchDomain(id: string): Promise<ChurchResult> {
  try {
    const row = await readRow(id);
    if (!row) return { ok: false, error: "That church no longer exists." };
    const host = cleanHost(row.customDomain);
    const config = edgeConfig();
    if (!host) return asResult(row);

    let dns = asDnsStatus(row.dnsStatus);
    let ssl = asSslStatus(row.sslStatus);
    let hostnameId = row.hostnameId;

    if (config.enabled) {
      if (!hostnameId) {
        const created = await createHostname(host);
        if (created.ok) {
          hostnameId = created.data.id;
          dns = created.data.dnsStatus;
          ssl = created.data.sslStatus;
        }
      } else {
        if (!(TTL_OK.has(dns) && TTL_OK.has(ssl))) await refreshHostname(hostnameId);
        const state = await getHostname(hostnameId);
        if (state.ok) {
          dns = state.data.dnsStatus;
          ssl = state.data.sslStatus;
        }
      }
    }

    // Live DNS is the tie-breaker: the provider can lag, the resolver rarely lies.
    const lookup = await checkCname(host, config.edgeTarget);
    if (lookup.status === "verified") dns = "verified";
    else if (lookup.status === "failed" && dns !== "verified") dns = "failed";

    const verifiedAt = dns === "verified" ? (row.domainVerifiedAt ?? new Date().toISOString()) : null;
    const saved = await saveState(id, {
      hostnameId,
      domainProvider: config.enabled ? "cloudflare-saas" : row.domainProvider ?? "manual",
      dnsStatus: dns,
      sslStatus: ssl,
      domainVerifiedAt: verifiedAt,
    });
    return asResult(saved);
  } catch {
    return { ok: false, error: "Could not check the domain. Try again." };
  }
}

/** What the Domain tab shows: provider mode, edge target and the live answer. */
export async function domainReportFor(id: string): Promise<DomainReport | null> {
  const row = await readRow(id);
  if (!row) return null;
  const config = edgeConfig();
  const host = cleanHost(row.customDomain);
  const mode: DomainMode = config.enabled ? "cloudflare-saas" : "manual";
  const found = host ? (await checkCname(host, config.edgeTarget)).found : null;
  const https = host ? await probeHttps(host) : null;
  return {
    mode: row.domainProvider ? (row.domainProvider as DomainMode) : mode,
    edgeTarget: config.edgeTarget,
    hostname: host,
    dnsStatus: row.dnsStatus,
    sslStatus: row.sslStatus,
    found,
    https,
    note: config.enabled ? undefined : "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID to create hostnames and certificates automatically.",
  };
}
