// Cloudflare for SaaS: automatic custom hostnames and certificates.
//
// Large SaaS products do not ask their customers to paste certificates or
// follow DNS through support tickets. The customer adds ONE CNAME to the
// platform's edge zone; the platform then creates the hostname at Cloudflare,
// which validates the DNS record and issues the TLS certificate on its own.
// That is exactly what these calls do — CCOS never touches a private key.
//
// Server only. Credentials come from the environment, never from the database:
//   CLOUDFLARE_API_TOKEN   token with Zone:SSL and Zone:Zone Settings access
//   CLOUDFLARE_ZONE_ID     the zone id of the platform edge zone (PLATFORM_DOMAIN)
//   CLOUDFLARE_EDGE_TARGET optional, CNAME target shown to churches
//
// With no credentials the module reports `enabled: false` and the console falls
// back to manual mode: the records are still explained and checked live, but
// nothing is created at the edge.

import { asDnsStatus, asSslStatus, type DnsStatus, type SslStatus } from "./domain-status";
import { edgeTargetDefault } from "./platform-domain";

const API = "https://api.cloudflare.com/client/v4";

export type EdgeConfig = {
  enabled: boolean;
  zoneId: string | null;
  edgeTarget: string;
};

/** What the console shows as the CNAME target for every church. */
export function edgeConfig(): EdgeConfig {
  const token = process.env["CLOUDFLARE_API_TOKEN"]?.trim();
  const zoneId = process.env["CLOUDFLARE_ZONE_ID"]?.trim();
  const edgeTarget = process.env["CLOUDFLARE_EDGE_TARGET"]?.trim() || edgeTargetDefault();
  return {
    enabled: Boolean(token && zoneId),
    zoneId: zoneId ?? null,
    edgeTarget,
  };
}

export type HostnameState = {
  id: string | null;
  dnsStatus: DnsStatus;
  sslStatus: SslStatus;
};

type CloudflareEnvelope<T> = {
  success: boolean;
  errors?: { code?: number; message?: string }[];
  result?: T;
};

type CloudflareHostname = {
  id?: string;
  hostname?: string;
  status?: string;
  ssl?: { status?: string };
};

/** Cloudflare's own words mapped onto the three states the console shows. */
function mapHostname(result: CloudflareHostname): HostnameState {
  const dns = result.status ?? "";
  const ssl = result.ssl?.status ?? "";
  return {
    id: result.id ?? null,
    dnsStatus: asDnsStatus(
      dns === "active" ? "verified" : dns === "pending" || dns === "test" ? "pending" : dns ? "failed" : "unconfigured",
    ),
    sslStatus: asSslStatus(
      ssl === "active"
        ? "active"
        : ssl.startsWith("pending")
          ? "pending"
          : ssl
            ? "failed"
            : "none",
    ),
  };
}

async function call<T>(
  path: string,
  init: RequestInit,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const config = edgeConfig();
  const token = process.env["CLOUDFLARE_API_TOKEN"]?.trim();
  if (!config.enabled || !token || !config.zoneId) {
    return { ok: false, error: "No edge credentials configured." };
  }
  try {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const body = (await response.json()) as CloudflareEnvelope<T>;
    if (!response.ok || !body.success || body.result === undefined) {
      const first = body.errors?.[0]?.message;
      return { ok: false, error: first ?? `Cloudflare answered ${response.status}.` };
    }
    return { ok: true, data: body.result };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The edge request failed." };
  }
}

/**
 * Ask the edge to accept this hostname and issue its certificate. Cloudflare
 * then keeps re-checking the DNS record and retrying the certificate on its
 * own — the console only has to read the status back.
 */
export async function createHostname(hostname: string) {
  const config = edgeConfig();
  if (!config.zoneId) return { ok: false as const, error: "No edge credentials configured." };
  return call<CloudflareHostname>(`/zones/${config.zoneId}/custom_hostnames`, {
    method: "POST",
    body: JSON.stringify({
      hostname,
      ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } },
    }),
  }).then((result) =>
    result.ok ? { ok: true as const, data: mapHostname(result.data) } : result,
  );
}

export async function getHostname(hostnameId: string) {
  const config = edgeConfig();
  if (!config.zoneId) return { ok: false as const, error: "No edge credentials configured." };
  return call<CloudflareHostname>(
    `/zones/${config.zoneId}/custom_hostnames/${hostnameId}`,
    { method: "GET" },
  ).then((result) => (result.ok ? { ok: true as const, data: mapHostname(result.data) } : result));
}

export async function deleteHostname(hostnameId: string) {
  const config = edgeConfig();
  if (!config.zoneId) return { ok: false as const, error: "No edge credentials configured." };
  return call<CloudflareHostname>(
    `/zones/${config.zoneId}/custom_hostnames/${hostnameId}`,
    { method: "DELETE" },
  ).then((result) => (result.ok ? { ok: true as const, data: mapHostname(result.data) } : result));
}

/** Force Cloudflare to re-check DNS and retry the certificate right away. */
export async function refreshHostname(hostnameId: string) {
  return callEmpty(`/zones/${edgeConfig().zoneId}/custom_hostnames/${hostnameId}/refresh`);
}

async function callEmpty(path: string) {
  const config = edgeConfig();
  if (!config.zoneId) return { ok: false as const, error: "No edge credentials configured." };
  const result = await call<CloudflareHostname>(path, { method: "POST" });
  return result.ok ? { ok: true as const } : result;
}
