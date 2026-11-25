/**
 * The platform's own domain — the one place to change when the product moves.
 *
 * A church gets `<slug>.<platform domain>` for free, and the edge that serves
 * custom domains lives at `edge.<platform domain>`. Neither of those is stored
 * in the database: both are derived from here, so moving the platform to a new
 * domain needs no data migration, only a new value.
 *
 * Nothing in this file touches the database or the server runtime, so the dev
 * console, the portal and the server modules can all read the same answer.
 */

/** The platform's permanent domain: Church Operations System. */
export const DEFAULT_PLATFORM_DOMAIN = "coss.life";

/** Hosts that belong to the platform itself rather than to any one church. */
const EXTRA_PLATFORM_HOSTS = [
  // The domain the platform ran on before it moved to coss.life. Kept so existing
  // church links, bookmarks and emailed credential slips keep working.
  "nextlevelpanel.site",
  "lovable.app",
  "lovable.dev",
  "lovableproject.com",
  "localhost",
  "127.0.0.1",
];

/**
 * Environment values, whichever runtime we are in: the server has `process.env`,
 * the browser bundle gets the injected `VITE_*` values instead.
 */
function readEnv(): Record<string, string | undefined> | undefined {
  const fromProcess =
    typeof process !== "undefined" && process.env ? process.env : undefined;
  if (fromProcess) return fromProcess;
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  return meta.env;
}

/** Strip protocol, port, path and filler characters from a configured domain. */
function cleanDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split(/[/:?#]/)[0]!
    .replace(/\.$/, "")
    .trim();
}

/**
 * The platform domain to use: `PLATFORM_DOMAIN` (server) or `VITE_PLATFORM_DOMAIN`
 * (browser) when set, otherwise the default above. Never empty.
 */
export function platformDomain(): string {
  const env = readEnv();
  const configured = env?.["PLATFORM_DOMAIN"] ?? env?.["VITE_PLATFORM_DOMAIN"];
  const cleaned = configured ? cleanDomain(configured) : "";
  return cleaned || DEFAULT_PLATFORM_DOMAIN;
}

/** `.coss.life` — what a church subdomain ends with. */
export function churchSubdomainSuffix(): string {
  return `.${platformDomain()}`;
}

/** `grace.coss.life` — a church's free portal address. */
export function churchSubdomainFor(slug: string): string {
  return `${slug}${churchSubdomainSuffix()}`;
}

/**
 * `dev.coss.life` — the console's own address.
 *
 * The developer console used to sit at `coss.life/dev`, one folder inside the
 * product's site. It is a separate property with its own front page and its own
 * paths, so it gets its own host: one change here moves it, and nothing has to
 * remember the address twice.
 */
export function consoleHostName(): string {
  return `dev.${platformDomain()}`;
}

/**
 * Hosts that serve the console. The first is the real address; the local ones
 * let the console be opened on this machine without a DNS record.
 */
export function consoleHostNames(): string[] {
  return [consoleHostName(), "dev.localhost", "console.localhost"];
}

/** An absolute address on the console's host, e.g. `https://dev.coss.life/console`. */
export function consoleUrl(path = "/"): string {
  const cleaned = path.startsWith("/") ? path : `/${path}`;
  return `https://${consoleHostName()}${cleaned}`;
}

/** Every host that is the platform itself, or a preview of it. */
export function platformRootDomains(): string[] {
  return [platformDomain(), ...EXTRA_PLATFORM_HOSTS];
}

/** The CNAME target churches point at: `edge.coss.life`. */
export function edgeTargetDefault(): string {
  return `edge.${platformDomain()}`;
}
