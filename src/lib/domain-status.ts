// Pure domain / DNS / SSL vocabulary for the `/dev` console.
//
// Nothing here talks to the network or the database: these are the shared
// labels, tones and next-step wording used by both the server checks and the
// Domain tab, so the console and the backend always agree on what a status
// means. Safe to import from any file.

import type { ChurchRecord } from "./church-directory";

export type DnsStatus = "unconfigured" | "pending" | "verified" | "failed";
export type SslStatus = "none" | "pending" | "active" | "failed";

export const dnsStatuses: DnsStatus[] = ["unconfigured", "pending", "verified", "failed"];
export const sslStatuses: SslStatus[] = ["none", "pending", "active", "failed"];

/**
 * How custom hostnames are handled:
 * - cloudflare-saas: the platform creates the hostname at the edge and Cloudflare
 *   issues the certificate automatically (what large SaaS products do).
 * - manual: no edge credentials configured, so the church publishes the record
 *   itself and the console only reports what it sees.
 */
export type DomainMode = "cloudflare-saas" | "manual";

export function asDnsStatus(value: string | undefined): DnsStatus {
  return (dnsStatuses as string[]).includes(value ?? "") ? (value as DnsStatus) : "unconfigured";
}

export function asSslStatus(value: string | undefined): SslStatus {
  return (sslStatuses as string[]).includes(value ?? "") ? (value as SslStatus) : "none";
}

export function dnsStatusLabel(value: DnsStatus): string {
  return value === "unconfigured"
    ? "no records found"
    : value === "pending"
      ? "waiting for DNS"
      : value === "verified"
        ? "DNS verified"
        : "DNS mismatch";
}

export function sslStatusLabel(value: SslStatus): string {
  return value === "none"
    ? "not requested"
    : value === "pending"
      ? "issuing certificate"
      : value === "active"
        ? "HTTPS active"
        : "certificate failed";
}

/**
 * What an HTTPS attempt on the church's own domain found. Kept here (no server
 * imports) so the console and the DNS probe describe the same facts.
 */
export type HttpsProbe = {
  /** Answered at all: the TCP/TLS layer worked. */
  reached: boolean;
  /** Response code, when we got one. */
  status: number | null;
  /** A certificate was presented and accepted. */
  ssl: boolean;
  /** Cloudflare refused the record (Error 1000 family). */
  blocked: boolean;
  /** Short technical line, for the console's detail row. */
  detail: string;
};

/** One plain sentence for the diagnostics result — never a raw error code. */
export function httpsVerdict(probe: HttpsProbe | null): string {
  if (!probe) return "Save a domain, then run the check to see what HTTPS answers.";
  if (probe.blocked) {
    return "Cloudflare is refusing this hostname (Error 1000). Set the record's proxy status to DNS Only (grey cloud), then re-check.";
  }
  if (!probe.reached) {
    return "HTTPS did not answer yet. The record may still be spreading, or the certificate is not issued.";
  }
  if (!probe.ssl) {
    return "The host answered but no valid certificate was offered yet. Re-check in a minute — issuing is automatic.";
  }
  if (probe.status !== null && probe.status < 400) {
    return `HTTPS is live — the site answered ${probe.status}. Nothing else to do.`;
  }
  return `HTTPS answered ${probe.status ?? "an error"}. The record points here, but the app rejected the request — check the host detection panel below.`;
}

/** Tone classes reused by pills, dots and rows. */
export function statusTone(value: string): string {
  if (value === "verified" || value === "active") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (value === "pending") return "border-amber-200 bg-amber-50 text-amber-800";
  if (value === "failed") return "border-destructive/30 bg-destructive/10 text-destructive";
  return "border-border bg-muted/40 text-muted-foreground";
}

export type DomainState = {
  mode: DomainMode;
  hostname: string | null;
  dnsStatus: DnsStatus;
  sslStatus: SslStatus;
  hostnameId?: string | undefined;
  verifiedAt?: string | undefined;
};

/** Everything the Domain tab needs about one church, read off the church record. */
export function domainStateFor(church: ChurchRecord, mode: DomainMode): DomainState {
  return {
    mode,
    hostname: church.customDomain?.trim() || null,
    dnsStatus: church.customDomain ? asDnsStatus(church.dnsStatus) : "unconfigured",
    sslStatus: church.customDomain ? asSslStatus(church.sslStatus) : "none",
    hostnameId: church.hostnameId,
    verifiedAt: church.domainVerifiedAt,
  };
}

/** The single sentence telling the user what happens next. */
export function nextStepFor(state: DomainState): string {
  if (state.mode === "manual") {
    return "Add the edge credentials so hostnames and certificates are created automatically.";
  }
  if (!state.hostname) {
    return "Type the church's own domain, then run the check — DNS and SSL are handled for them.";
  }
  if (state.dnsStatus === "verified" && state.sslStatus === "active") {
    return "Nothing to do — HTTPS is live on the church's own domain.";
  }
  if (state.dnsStatus === "verified") {
    return "DNS is pointing correctly. The certificate is being issued now; check again in a minute.";
  }
  if (state.dnsStatus === "failed") {
    return "The record points somewhere else. Update the CNAME to the target below and re-check.";
  }
  return "The record is not visible yet. Re-check once the church's DNS provider picks it up.";
}

/** The three states a church's own domain moves through, in order. */
export function domainSteps(state: DomainState): { key: string; label: string; done: boolean }[] {
  if (!state.hostname) {
    return [
      { key: "domain", label: "Domain saved", done: false },
      { key: "dns", label: "DNS pointing at CCOS", done: false },
      { key: "ssl", label: "Certificate issued", done: false },
    ];
  }
  return [
    { key: "domain", label: "Domain saved", done: true },
    { key: "dns", label: "DNS pointing at CCOS", done: state.dnsStatus === "verified" },
    { key: "ssl", label: "Certificate issued", done: state.sslStatus === "active" },
  ];
}
