/**
 * Which tenant a request arrived for, read from the address it was made to.
 *
 * In a white-label portal the domain *is* the tenant: a visitor on
 * `portal.gracechurch.ph` or `grace.nextlevelpanel.site` must land in Grace's portal
 * without typing a church name. The host therefore has to be read carefully —
 * behind a proxy or Cloudflare the request URL still says `localhost`, so the
 * forwarded host comes first and the URL is only the last resort.
 */

import {
  churchSubdomainSuffix,
  platformRootDomains,
} from "./platform-domain";

/** Hosts that belong to the platform itself rather than to any one church. */
export const PLATFORM_ROOT_DOMAINS = platformRootDomains();

/** The free subdomain every church gets, e.g. `grace.nextlevelpanel.site`. */
export const CHURCH_SUBDOMAIN_SUFFIX = churchSubdomainSuffix();

/**
 * Lowercase a host, drop the protocol, the port, the path and any trailing dot.
 * Stored domains are kept in this shape, so a lookup only ever compares like
 * with like.
 */
export function normalizeDomain(raw: string | null | undefined): string {
  if (!raw) return "";
  const withoutProtocol = raw.trim().toLowerCase().replace(/^https?:\/\//, "");
  const hostPart = withoutProtocol.split(/[/?#]/)[0] ?? "";
  const withoutPort = hostPart.split(":")[0] ?? "";
  return withoutPort.replace(/\.$/, "").trim();
}

/** True when the host is the platform itself or one of its own preview hosts. */
export function isPlatformHost(host: string): boolean {
  return PLATFORM_ROOT_DOMAINS.some((root) => host === root || host.endsWith(`.${root}`));
}

export type HostInput = {
  /** `X-Forwarded-Host` — what the proxy or edge saw. */
  forwardedHost?: string | null | undefined;
  /** The `Host` header of the original request. */
  host?: string | null | undefined;
  /** The request URL, used only when neither header is present. */
  url: string;
};

export type HostResolution = {
  rawHost: string;
  /** The platform console or marketing site, not a church portal. */
  isPlatformRoot: boolean;
  /** The `<slug>` of `<slug>.<platform domain>`, when the request used a free subdomain. */
  subdomainSlug: string | null;
  /** The custom domain the request used, when it was a church's own domain. */
  customDomain: string | null;
};

/**
 * Where a proxy may stack several hosts into one header, only the first is the
 * one the visitor actually used; the rest are hops on the way in.
 */
function firstHost(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const first = raw.split(",")[0];
  const trimmed = first?.trim();
  return trimmed ? trimmed : undefined;
}

/** Work out which of the three entry modes — custom domain, subdomain, platform root — this request used. */
export function extractHost(input: HostInput): HostResolution {
  // `X-Forwarded-Host` can arrive as `portal.gracechurch.ph, edge.example.com`,
  // so it is split before anything else; reading the whole string would invent
  // a host that no church owns and lock a visitor out of their own portal.
  const rawHost = normalizeDomain(
    firstHost(input.forwardedHost) ?? firstHost(input.host) ?? new URL(input.url).hostname,
  );

  if (!rawHost) {
    // No usable host means no tenant can be derived; treat it as the platform.
    return { rawHost: "", isPlatformRoot: true, subdomainSlug: null, customDomain: null };
  }

  const isSubdomain = rawHost.endsWith(CHURCH_SUBDOMAIN_SUFFIX) && rawHost !== CHURCH_SUBDOMAIN_SUFFIX.slice(1);
  const subdomainSlug = isSubdomain ? rawHost.slice(0, -CHURCH_SUBDOMAIN_SUFFIX.length) : null;
  // A church subdomain host is also "on the platform's domain", but it names a
  // church, so it is deliberately not treated as the platform root.
  const isPlatformRoot = !isSubdomain && isPlatformHost(rawHost);
  const customDomain = !isSubdomain && !isPlatformRoot ? rawHost : null;

  return { rawHost, isPlatformRoot, subdomainSlug, customDomain };
}
