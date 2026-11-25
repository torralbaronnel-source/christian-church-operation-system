/**
 * Which tenant a request arrived for, read from the address it was made to.
 *
 * In a white-label portal the domain *is* the tenant: a visitor on
 * `portal.gracechurch.ph` or `grace.coss.life` must land in Grace's portal
 * without typing a church name. The host therefore has to be read carefully —
 * behind a proxy or Cloudflare the request URL still says `localhost`, so the
 * forwarded host comes first and the URL is only the last resort.
 */

import {
  churchSubdomainSuffix,
  consoleHostNames,
  platformRootDomains,
} from "./platform-domain";
// Reserved labels belong to the platform, and provisioning refuses them as
// church slugs, so no church can ever own one.
import { RESERVED_SLUGS } from "./church-directory";

/** Hosts that belong to the platform itself rather than to any one church. */
export const PLATFORM_ROOT_DOMAINS = platformRootDomains();

/** The free subdomain every church gets, e.g. `grace.coss.life`. */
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
  /** The console's own address — `dev.coss.life` — rather than the product site. */
  isConsoleHost: boolean;
  /** The `<slug>` of `<slug>.<platform domain>`, when the request used a free subdomain. */
  subdomainSlug: string | null;
  /** The custom domain the request used, when it was a church's own domain. */
  customDomain: string | null;
};

/**
 * The developer console is a platform property, and it now has its own address.
 *
 * It answers on `dev.coss.life` — the console site, with its own front page —
 * and still on the product's own root, where typed links and bookmarks for the
 * old `/dev` address land before they are sent across. A church host — a free
 * subdomain or a church's own domain — offers that church's portal instead, so a
 * console session there must be ignored.
 *
 * Both sides of the app read this one rule: the server deciding whether to
 * answer with a platform staff session, and the browser deciding whether the
 * console may open.
 */
export function servesDeveloperConsole(host: HostResolution): boolean {
  return host.isConsoleHost || host.isPlatformRoot;
}

/** Is this host the console's own site, rather than the product's? */
export function isConsoleHostName(rawHost: string): boolean {
  return consoleHostNames().includes(normalizeDomain(rawHost));
}

/**
 * Where the page in the browser is running, worked out from its own address.
 *
 * Uses `extractHost`, so the browser and the server can never disagree about
 * what counts as a church address. There is no `window` on the server, so there
 * the request's own headers are the truth and this reports the platform root.
 */
export function currentHostResolution(): HostResolution {
  if (typeof window === "undefined") {
    return { rawHost: "", isPlatformRoot: true, isConsoleHost: false, subdomainSlug: null, customDomain: null };
  }
  return extractHost({ url: window.location.href });
}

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
    return { rawHost: "", isPlatformRoot: true, isConsoleHost: false, subdomainSlug: null, customDomain: null };
  }

  const isSubdomain = rawHost.endsWith(CHURCH_SUBDOMAIN_SUFFIX) && rawHost !== CHURCH_SUBDOMAIN_SUFFIX.slice(1);
  const candidateSlug = isSubdomain ? rawHost.slice(0, -CHURCH_SUBDOMAIN_SUFFIX.length) : null;
  // `www`, `api`, `edge` and the rest are the platform's own hosts, not churches
  // that happen to carry that name: provisioning refuses those slugs, so no
  // church can own one. Reading `www.coss.life` as a church called "www" hid the
  // product page there and asked for a portal that does not exist.
  const subdomainSlug = candidateSlug && !RESERVED_SLUGS.includes(candidateSlug) ? candidateSlug : null;
  // A church subdomain host is also "on the platform's domain", but it names a
  // church, so it is deliberately not treated as the platform root. A reserved
  // label, by contrast, is the platform's own address.
  const isPlatformRoot = subdomainSlug ? false : isPlatformHost(rawHost);
  const customDomain = !isSubdomain && !isPlatformRoot ? rawHost : null;

  return { rawHost, isPlatformRoot, isConsoleHost: isConsoleHostName(rawHost), subdomainSlug, customDomain };
}
