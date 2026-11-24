// Pure DNS / domain guidance for the `/dev` console.
//
// The one job of this file: turn a church's own domain into the exact values a
// DNS provider expects — a RELATIVE host ("portal", or "@" for a bare domain),
// the edge target, the TTL and the proxy rule — per provider. No network, no
// database, so the console can render and copy the values instantly.
//
// Why the relative host matters: providers attach their own zone automatically.
// Typing "portal.gracechurch.ph" into Namecheap's Host field produces
// "portal.gracechurch.ph.gracechurch.ph", and the domain silently never works.

import { DEFAULT_PLATFORM_DOMAIN, edgeTargetDefault } from "./platform-domain";

/** Which provider's instructions to show. */
export type DnsProvider = "cloudflare" | "namecheap" | "godaddy" | "other";

export const dnsProviders: { key: DnsProvider; label: string; blurb: string }[] = [
  { key: "cloudflare", label: "Cloudflare", blurb: "Grey cloud (DNS only) — never proxied." },
  { key: "namecheap", label: "Namecheap", blurb: "Host field takes the prefix only." },
  { key: "godaddy", label: "GoDaddy", blurb: "Name field takes the prefix only." },
  { key: "other", label: "Others", blurb: "Any panel with Type / Name / Value." },
];

/** The exact cell a provider wants, ready to copy or read out loud. */
export type GuidanceRow = {
  /** What the provider calls this field ("Host", "Target", "TTL"…). */
  label: string;
  value: string;
  /** One line explaining the field, shown under the value. */
  hint?: string;
  /** Rule of thumb the row obeys — shown as a tiny warning when it matters. */
  important?: boolean;
};

export type DnsGuidance = {
  provider: DnsProvider;
  /** The relative host: "portal", or "@" for a bare domain. */
  host: string;
  /** The domain the church typed, cleaned: "portal.gracechurch.ph". */
  domain: string;
  target: string;
  rows: GuidanceRow[];
  /** Only present when the record sits on a bare (apex) domain. */
  apexNote?: string | undefined;
};

/** Strip `https://`, paths, ports, trailing dots and stray spaces. */
export function cleanDomainInput(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\s/g, "")
    .replace(/\.$/, "")
    .split(/[/:?#]/)[0]!
    .replace(/\.$/, "")
    .trim();
}

/** True when the hostname has no subdomain of its own: "gracechurch.ph". */
export function isApexDomain(hostname: string): boolean {
  const host = cleanDomainInput(hostname);
  if (!host) return false;
  // Two labels is an apex for every common TLD ("church.ph"); three or more is
  // a subdomain ("portal.church.ph"), except for two-part suffixes like ".com.ph".
  const labels = host.split(".");
  if (labels.length <= 2) return true;
  if (labels.length === 3) {
    const known = ["com", "co", "org", "net", "gov", "edu", "ne", "or", "ac"];
    return known.includes(labels[1]!);
  }
  return false;
}

/**
 * The host value a DNS provider expects: the prefix only ("portal"), or "@"
 * when the church wants its bare domain to serve the portal.
 */
export function relativeHostFor(hostname: string): string {
  const host = cleanDomainInput(hostname);
  if (!host) return "@";
  if (isApexDomain(host)) return "@";
  return host.split(".")[0]!;
}

/** Is this a plausible hostname to save? (used to block obvious typos) */
export function looksLikeHostname(raw: string): boolean {
  const host = cleanDomainInput(raw);
  if (!host || host.length > 253) return false;
  if (!host.includes(".")) return false;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && !host.startsWith("-") && !host.endsWith("-");
}

/**
 * Build the provider-specific record values for a church's own domain.
 * Returns `null` when no domain is set, so the console shows the setup panel
 * instead of an empty table.
 */
export function computeDnsGuidance(
  customDomain: string | null | undefined,
  provider: DnsProvider = "cloudflare",
  platformDomain: string = DEFAULT_PLATFORM_DOMAIN,
): DnsGuidance | null {
  const domain = cleanDomainInput(customDomain);
  if (!domain) return null;

  const host = relativeHostFor(domain);
  const target = edgeTargetDefault() || `edge.${platformDomain}`;
  const apex = host === "@";

  const shared: GuidanceRow[] = [{ label: "Type", value: "CNAME" }];

  const byProvider: Record<DnsProvider, GuidanceRow[]> = {
    cloudflare: [
      ...shared,
      { label: "Name", value: host, hint: "Prefix only — Cloudflare appends the zone." },
      { label: "Target", value: target, hint: "The CCOS edge that serves certificates." },
      {
        label: "Proxy status",
        value: "DNS Only (grey cloud)",
        hint: "Orange cloud proxies to Lovable's IP and triggers Error 1000.",
        important: true,
      },
      { label: "TTL", value: "Auto" },
    ],
    namecheap: [
      { label: "Type", value: "CNAME Record" },
      { label: "Host", value: host, hint: "Never the whole domain — Namecheap appends it." },
      { label: "Target", value: target },
      { label: "TTL", value: "Automatic" },
    ],
    godaddy: [
      ...shared,
      { label: "Name", value: host },
      { label: "Value", value: target },
      { label: "TTL", value: "1/2 Hour" },
    ],
    other: [
      ...shared,
      { label: "Name / Host", value: host, hint: "Prefix only, unless the panel says otherwise." },
      { label: "Value / Target", value: target },
      { label: "TTL", value: "300 (5 minutes)" },
    ],
  };

  return {
    provider,
    host,
    domain,
    target,
    rows: byProvider[provider],
    apexNote: apex
      ? "This is the church's bare domain, so the host value is @. Some providers also want the CNAME at @ plus an A record fallback — check with the provider if @ is rejected."
      : undefined,
  };
}

export const PLATFORM_WORKER_PLACEHOLDER = "__CCOS_PLATFORM_DOMAIN__";

/** The one-time platform owner setup, kept in one place for the console card. */
export const PLATFORM_WORKER_CODE = `/**
 * CCOS multi-tenant subdomain proxy.
 * Sends *.${PLATFORM_WORKER_PLACEHOLDER} to the main app while keeping the tenant host.
 */
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const tenantHost = url.hostname; // e.g. grace.${PLATFORM_WORKER_PLACEHOLDER}

    url.hostname = "${PLATFORM_WORKER_PLACEHOLDER}";

    const forwarded = new Request(url.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: "manual",
    });

    forwarded.headers.set("X-Forwarded-Host", tenantHost);
    forwarded.headers.set("Host", "${PLATFORM_WORKER_PLACEHOLDER}");

    return fetch(forwarded);
  },
};`;

/** The worker script with the live platform domain filled in. */
export function platformWorkerCode(domain: string = DEFAULT_PLATFORM_DOMAIN) {
  return PLATFORM_WORKER_CODE.split(PLATFORM_WORKER_PLACEHOLDER).join(domain);
}

/** Built once at render time so the code above and the card never drift apart. */
export function platformSetupSteps(platformDomain: string = DEFAULT_PLATFORM_DOMAIN) {
  return [
    {
      title: "Create the Worker",
      detail: `Cloudflare dashboard → Workers & Pages → Create Worker. Paste the script below and deploy it.`,
    },
    {
      title: "Add the route",
      detail: `Worker → Settings → Routes → add *.${platformDomain}/* on the ${platformDomain} zone.`,
    },
    {
      title: "Add the wildcard record",
      detail: `DNS → add an A record named * pointing at 192.0.2.1, proxied (orange cloud). That only triggers the Worker — nothing is served from that IP.`,
    },
    {
      title: "Done",
      detail: `Every <slug>.${platformDomain} now reaches the app automatically, with universal SSL and no per-church setup.`,
    },
  ];
}
