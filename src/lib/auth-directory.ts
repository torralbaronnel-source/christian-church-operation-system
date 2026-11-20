import { z } from "zod";
export const loginSchema = z.object({ churchId: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(1024) });
export const sessionClaimsSchema = z.object({ sub: z.string().min(1), personId: z.string().min(1), churchId: z.string().min(1), jti: z.string().min(1), isPlatform: z.boolean().optional() });
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
export const LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_SECONDS = 900;
export function loginBlocked(attempts: number, expiresAt: number, now: number) { return attempts >= LOGIN_ATTEMPTS && expiresAt > now; }
export function tenantMatches(sessionChurchId: string, requestedChurchId?: string | null) { return Boolean(sessionChurchId) && (!requestedChurchId || sessionChurchId === requestedChurchId); }
export function sameOrigin(request: Request) { const origin = request.headers.get("origin"); return Boolean(origin && origin === new URL(request.url).origin); }
export type ChurchBrand = { id: string; slug: string; name: string; logoUrl: string | null; faviconUrl: string | null; primaryColor: string; accentColor: string; enabledModules?: string[] };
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