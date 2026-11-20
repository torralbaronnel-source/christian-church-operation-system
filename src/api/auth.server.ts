import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churchAuthThrottle, churches, people } from "@/lib/schema";
import { loginSchema, SESSION_SECONDS, LOGIN_WINDOW_SECONDS, loginBlocked, sameOrigin, type AuthState } from "@/lib/auth-directory";
import { authenticatePassword } from "@/lib/workos.server";
import { issueChurchSession, sessionCookieName, verifyChurchSession } from "@/lib/auth-session.server";
import { personPermissionSnapshot } from "@/features/permissions/permissions.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";

export const authApi = new Hono();
authApi.use("/*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });
authApi.onError((_error, c) => c.json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503));
const generic = "Invalid email, password, or church access.";
const cookie = (secure: boolean) => ({ httpOnly: true, secure, sameSite: "Lax" as const, path: "/" });
async function digest(value: string) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map(b => b.toString(16).padStart(2, "0")).join(""); }
async function limited(id: string) {
  const db = await getDb(); const now = Math.floor(Date.now() / 1000);
  const [row] = await db.select().from(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
  return Boolean(row && loginBlocked(row.attempts, row.expiresAt, now));
}
async function failed(id: string) {
  const db = await getDb(); const now = Math.floor(Date.now() / 1000);
  await db.insert(churchAuthThrottle).values({ id, attempts: 1, expiresAt: now + LOGIN_WINDOW_SECONDS }).onConflictDoUpdate({ target: churchAuthThrottle.id, set: { attempts: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.attempts} + 1 else 1 end`, expiresAt: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.expiresAt} else ${now + LOGIN_WINDOW_SECONDS} end` } });
}

authApi.get("/domain", async c => {
  const host = new URL(c.req.url).hostname.toLowerCase(); const db = await getDb();
  const [church] = await db.select({ id: churches.id, slug: churches.slug, name: churches.name, logoUrl: churches.logoUrl, faviconUrl: churches.faviconUrl, primaryColor: churches.primaryColor, accentColor: churches.accentColor }).from(churches).where(and(eq(churches.customDomain, host), eq(churches.status, "active"), eq(churches.dnsStatus, "verified")));
  return c.json(church ?? null);
});

authApi.get("/churches/:slug", async c => {
  const db = await getDb(); const slug = c.req.param("slug").toLowerCase();
  const [church] = await db.select({ id: churches.id, slug: churches.slug, name: churches.name, logoUrl: churches.logoUrl, faviconUrl: churches.faviconUrl, primaryColor: churches.primaryColor, accentColor: churches.accentColor }).from(churches).where(and(eq(churches.slug, slug), eq(churches.status, "active")));
  return church ? c.json(church) : c.json({ error: "Church not found." }, 404);
});

authApi.post("/login", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Enter your email and password." }, 400);
  const { churchId, email, password } = parsed.data;
  const throttleId = await digest(`${churchId}|${email}`);
  const ipId = await digest(`ip|${c.req.header("CF-Connecting-IP") ?? "local"}`);
  if (await limited(throttleId) || await limited(ipId)) return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  await failed(throttleId); await failed(ipId);
  const db = await getDb();
  const [church] = await db.select().from(churches).where(and(eq(churches.id, churchId), eq(churches.status, "active")));
  const [person] = church ? await db.select().from(people).where(and(eq(people.churchId, churchId), eq(people.email, email), eq(people.status, "active"))) : [];
  const result = await authenticatePassword(email, password);
  const user = result.ok ? result.data.user : null;
  if (!church || !person || !user || user.email_verified !== true || user.email.toLowerCase() !== email || (person.workosUserId && person.workosUserId !== user.id)) return c.json({ error: generic }, 401);
  if (!person.workosUserId) await db.update(people).set({ workosUserId: user.id }).where(and(eq(people.id, person.id), eq(people.churchId, churchId)));
  const bound = { ...person, workosUserId: user.id };
  setCookie(c, sessionCookieName, await issueChurchSession(bound), { ...cookie(new URL(c.req.url).protocol === "https:"), maxAge: SESSION_SECONDS });
  await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, throttleId));
  await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, ipId));
  await writeAudit({ actor: person.id, action: "create", entity: "auth_session", entityId: person.id, churchId, summary: `${person.fullName} signed in` }).catch(() => undefined);
  return c.json({ ok: true });
});

authApi.get("/me", async c => {
  c.header("Cache-Control", "no-store");
  const session = await verifyChurchSession(getCookie(c, sessionCookieName));
  if (!session) return c.json({ authenticated: false, developer: await hasDevSession(getCookie(c, devCookieName)) } satisfies AuthState);
  const { permissions, roleName } = await personPermissionSnapshot(session.church.id, session.person.id);
  const { church, person } = session;
  return c.json({ authenticated: true, user: { id: person.id, churchId: church.id, email: person.email, name: person.fullName, title: person.title, role: roleName, roleSlug: person.roleSlug, church: { id: church.id, slug: church.slug, name: church.name, logoUrl: church.logoUrl, faviconUrl: church.faviconUrl, primaryColor: church.primaryColor, accentColor: church.accentColor }, permissions } } satisfies AuthState);
});

authApi.post("/logout", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const session = await verifyChurchSession(getCookie(c, sessionCookieName));
  if (session) { const db = await getDb(); await db.delete(churchAuthSessions).where(and(eq(churchAuthSessions.id, session.claims.jti), eq(churchAuthSessions.churchId, session.claims.churchId))); await writeAudit({ actor: session.person.id, action: "delete", entity: "auth_session", entityId: session.person.id, churchId: session.church.id, summary: `${session.person.fullName} signed out` }).catch(() => undefined); }
  deleteCookie(c, sessionCookieName, cookie(new URL(c.req.url).protocol === "https:"));
  return c.json({ ok: true });
});