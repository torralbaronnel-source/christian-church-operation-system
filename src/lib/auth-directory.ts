import { z } from "zod";
export const loginSchema = z.object({ churchId: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(1024) });
export const sessionClaimsSchema = z.object({ sub: z.string().min(1), personId: z.string().min(1), churchId: z.string().min(1), jti: z.string().min(1), isPlatform: z.boolean().optional() });
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
export const LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_SECONDS = 900;
export function loginBlocked(attempts: number, expiresAt: number, now: number) { return attempts >= LOGIN_ATTEMPTS && expiresAt > now; }
export function tenantMatches(sessionChurchId: string, requestedChurchId?: string | null) { return Boolean(sessionChurchId) && (!requestedChurchId || sessionChurchId === requestedChurchId); }
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.origin === new URL(request.url).origin) return true;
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
export type ChurchBrand = { id: string; slug: string; name: string; logoUrl: string | null; faviconUrl: string | null; primaryColor: string; accentColor: string; enabledModules?: string[]; welcomeMessage?: string | null; serviceTimes?: unknown; campusAddress?: string | null; contactPhone?: string | null; givingUrl?: string | null };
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
export type AuthState = { authenticated: false; developer?: boolean } | { authenticated: true; user: { id: string; churchId: string; email: string; name: string; title: string | null; role: string | null; roleSlug: string; platformRole?: PlatformTier | null; church: ChurchBrand; permissions: Record<string, Record<string, boolean>> } };

const portalAuthSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false), developer: z.boolean().optional() }),
  z.object({ authenticated: z.literal(true), user: z.object({
    id: z.string().min(1), churchId: z.string().min(1), email: z.string(), name: z.string(),
    title: z.string().nullable(), role: z.string().nullable(), roleSlug: z.string(),
    platformRole: z.enum(["owner", "admin", "moderator"]).nullable().optional(),
    church: z.object({ id: z.string().min(1), slug: z.string().min(1), name: z.string(),
      logoUrl: z.string().nullable(), faviconUrl: z.string().nullable(), primaryColor: z.string(),
      accentColor: z.string(), enabledModules: z.array(z.string()).optional() }),
    permissions: z.record(z.record(z.boolean())),
  }) }),
]);

export class PlatformSessionError extends Error {
  constructor() { super("Open the developer console to continue with your platform staff session."); }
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
  return state as AuthState;
}