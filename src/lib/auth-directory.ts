import { z } from "zod";
// `churchId` is optional on purpose. A person who belongs to more than one church
// signs in once with their email and password, and the API answers which churches
// that identity may enter — the address bar no longer has to name one first.
export const loginSchema = z.object({ churchId: z.string().trim().min(1).max(120).optional(), email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(1024) });
export const selectChurchSchema = z.object({ ticket: z.string().trim().min(1).max(4096), churchId: z.string().trim().min(1).max(120) });
export const switchChurchSchema = z.object({ targetChurchId: z.string().trim().min(1).max(120) });
export const redeemHandoffSchema = z.object({ code: z.string().trim().min(1).max(4096) });
// A selection ticket only proves "this person really signed in" for the few minutes
// it takes to pick a church, and a switch handoff only for the second it takes a new
// tab on the target church to claim its session. Both are short so a leaked one ages out.
export const SELECTION_TICKET_SECONDS = 300;
export const SWITCH_HANDOFF_SECONDS = 120;
export const sessionClaimsSchema = z.object({ sub: z.string().min(1), personId: z.string().min(1), churchId: z.string().min(1), jti: z.string().min(1), isPlatform: z.boolean().optional() });
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
export const LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_SECONDS = 900;
export function loginBlocked(attempts: number, expiresAt: number, now: number) { return attempts >= LOGIN_ATTEMPTS && expiresAt > now; }
export function tenantMatches(sessionChurchId: string, requestedChurchId?: string | null) { return Boolean(sessionChurchId) && (!requestedChurchId || sessionChurchId === requestedChurchId); }
import { platformDomain, platformRootDomains } from "./platform-domain";

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.origin === new URL(request.url).origin) return true;
    // The API is served by the ccos-api worker, so a write arrives from the
    // app's own address rather than from the worker's. The platform's own
    // hosts are the only extra origins trusted that way.
    const originHost = originUrl.hostname.toLowerCase();
    const platform = platformDomain();
    if (platformRootDomains().some((host) => originHost === host || originHost.endsWith(`.${host}`)) || originHost === `edge.${platform}`) return true;
    // Behind a proxy (Cloudflare, an embedded preview, a church domain) the
    // request reaches us over localhost, so rebuild the visitor's real origin.
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    if (forwardedHost && originUrl.origin.toLowerCase() === `${forwardedProto}://${forwardedHost}`.toLowerCase()) return true;
    const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
    if (hostHeader && (originUrl.origin === `http://${hostHeader}` || originUrl.origin === `https://${hostHeader}`)) return true;
    return false;
  } catch {
    return false;
  }
}
/**
 * The site a host belongs to: `api.coss.life` and `gnccc.coss.life` both belong to
 * `coss.life`. Browsers compare cookies on this, so the session cookie rules do too.
 */
function siteOf(host: string) {
  const clean = (host || "").toLowerCase().split(":")[0]!.replace(/\.$/, "");
  if (!clean || clean === "localhost" || !clean.includes(".") || /^[\d.]+$/.test(clean)) return clean;
  const parts = clean.split(".");
  return parts.length <= 2 ? clean : parts.slice(-2).join(".");
}

/**
 * True when the page that made the request lives on the same site as the API —
 * the app on `coss.life` or `gnccc.coss.life` calling `api.coss.life`.
 *
 * A first-party request can be answered with a plain `SameSite=Lax` cookie, which
 * every browser keeps. A cross-site one (an embedded preview on `lovable.app`)
 * needs `SameSite=None; Secure; Partitioned` instead.
 */
export function sameSiteRequest(url: string, header: (name: string) => string | undefined) {
  const origin = header("origin") ?? header("referer");
  if (!origin) return false;
  try {
    const apiHost = header("x-forwarded-host")?.split(",")[0]?.trim() || new URL(url).host;
    const pageSite = siteOf(new URL(origin).hostname);
    return Boolean(pageSite) && pageSite === siteOf(apiHost);
  } catch {
    return false;
  }
}

export const logoSlots = ["logoUrl", "logoDarkUrl", "logoIconUrl", "faviconUrl", "appleTouchIconUrl"] as const;
export type SidebarStyle = "light" | "brand" | "dark";
export type BorderRadius = "compact" | "standard" | "rounded" | "smooth";

export type ChurchBrand = { id: string; slug: string; name: string; logoUrl: string | null; logoDarkUrl?: string | null; logoIconUrl?: string | null; faviconUrl: string | null; appleTouchIconUrl?: string | null; primaryColor: string; accentColor: string; sidebarStyle?: SidebarStyle; borderRadius?: BorderRadius; tagline?: string | null; enabledModules?: string[]; welcomeMessage?: string | null; serviceTimes?: unknown; campusAddress?: string | null; contactPhone?: string | null; givingUrl?: string | null };
/** The modules a church has switched on, read from its stored JSON setting. */
export function parseEnabledModules(raw: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    // A church with unreadable settings gets nothing, never everything.
    return [];
  }
}
/** A module is usable only when the developer console turned it on for this church. */
export function isModuleActive(church: { enabledModules?: string[] } | null | undefined, moduleId: string): boolean {
  return Boolean(church?.enabledModules?.includes(moduleId));
}
export type PlatformTier = "owner" | "admin" | "moderator";
// A Platform Owner session is shown as this synthetic profile so the existing
// portal hooks keep working. It is never written into any church's people table.
export type SessionPerson = { id: string; churchId: string; workosUserId: string; email: string; fullName: string; title: string; roleSlug: string; status: string; platformRole?: PlatformTier };
export type ChurchTerminology = { communityTerm: string; leaderTerm: string; financeTerm: string; ministryTerm: string; memberTerm: string; attendanceTerm: string };
/** One church an identity may enter, as the picker and the switcher show it. */
export type Membership = { churchId: string; name: string; slug: string; roleTitle: string; roleSlug: string; logoUrl: string | null; domain: string | null; isActive: boolean };
export type AuthState = { authenticated: false; developer?: boolean } | { authenticated: true; user: { id: string; churchId: string; email: string; name: string; title: string | null; role: string | null; roleSlug: string; platformRole?: PlatformTier | null; church: ChurchBrand; terminology: ChurchTerminology; permissions: Record<string, Record<string, boolean>> } };

const portalAuthSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false), developer: z.boolean().optional() }),
  z.object({ authenticated: z.literal(true), user: z.object({
    id: z.string().min(1), churchId: z.string().min(1), email: z.string(), name: z.string(),
    title: z.string().nullable(), role: z.string().nullable(), roleSlug: z.string(),
    platformRole: z.enum(["owner", "admin", "moderator"]).nullable().optional(),
    church: z.object({ id: z.string().min(1), slug: z.string().min(1), name: z.string(),
      logoUrl: z.string().nullable(), logoDarkUrl: z.string().nullable().optional(),
      logoIconUrl: z.string().nullable().optional(), faviconUrl: z.string().nullable(),
      appleTouchIconUrl: z.string().nullable().optional(),
      primaryColor: z.string(), accentColor: z.string(),
      sidebarStyle: z.enum(["light", "brand", "dark"]).optional(),
      borderRadius: z.enum(["compact", "standard", "rounded", "smooth"]).optional(),
      tagline: z.string().nullable().optional(),
      enabledModules: z.array(z.string()).optional() }),
    terminology: z.object({ communityTerm: z.string(), leaderTerm: z.string(), financeTerm: z.string(),
      ministryTerm: z.string(), memberTerm: z.string(), attendanceTerm: z.string() }).optional(),
    permissions: z.record(z.record(z.boolean())),
  }) }),
]);

export class PlatformSessionError extends Error {
  constructor() { super("Open the developer console to continue with your platform staff session."); }
}

/** What the portal says when a church has saved no wording of its own. */
export const defaultTerminology: ChurchTerminology = { communityTerm: "Church", leaderTerm: "Senior Pastor", financeTerm: "Tithes & Offering", ministryTerm: "Ministries", memberTerm: "Members", attendanceTerm: "Sunday Service" };

/** Read a church's stored wording, filling in anything it left blank. */
export function parseTerminology(raw: string | null | undefined): ChurchTerminology {
  if (!raw) return defaultTerminology;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaultTerminology;
    const row = parsed as Record<string, unknown>;
    const out = { ...defaultTerminology };
    for (const key of Object.keys(defaultTerminology) as (keyof ChurchTerminology)[]) {
      const value = row[key];
      if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 60);
    }
    return out;
  } catch {
    // Unreadable JSON means the church never saved wording: the defaults apply.
    return defaultTerminology;
  }
}

/** Platform identities are not church users and must never receive synthetic tenant grants. */
export function parsePortalAuthState(payload: unknown): AuthState {
  if (payload && typeof payload === "object" && "authenticated" in payload && payload.authenticated === true && "tier" in payload && payload.tier === "platform") {
    throw new PlatformSessionError();
  }
  const parsed = portalAuthSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Your church session is incomplete. Please sign in again.");
  const state = parsed.data;
  if (state.authenticated && state.user.churchId !== state.user.church.id) {
    throw new Error("Your church session does not match this church. Please sign in again.");
  }
  // A church that never chose its own wording is read as the neutral defaults,
  // so a screen reading `terminology.leaderTerm` can never hit undefined.
  if (state.authenticated && !state.user.terminology) {
    return { ...state, user: { ...state.user, terminology: defaultTerminology } } as AuthState;
  }
  return state as AuthState;
}