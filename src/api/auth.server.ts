import { z } from "zod";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churchAuthThrottle, churches, people, platformUsers } from "@/lib/schema";
import { loginSchema, SESSION_SECONDS, LOGIN_WINDOW_SECONDS, loginBlocked, parseEnabledModules, parseTerminology, sameOrigin, sameSiteRequest, type AuthState, type ChurchBrand, type ChurchTerminology } from "@/lib/auth-directory";
import { churchClosedMessage, type ChurchStatus } from "@/lib/church-directory";
import { authenticatePassword, updateWorkosUserProfile } from "@/lib/workos.server";
import { issueChurchSession, platformProfile, platformRoleLabels, platformRoles, resolveIdentity, sessionCookieName, sessionTokenFrom, verifyChurchSession } from "@/lib/auth-session.server";
import { personPermissionSnapshot } from "@/features/permissions/permissions.server";
import { platformOwnerMatrix } from "@/features/permissions/permissions-directory";
import { writeAudit } from "@/features/audit-log/audit.server";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { extractHost, servesDeveloperConsole } from "@/lib/host-resolution";

// The sign-in endpoints. Identity itself stays in WorkOS: this module only
// turns a verified WorkOS session into a CCOS profile. A platform operator gets
// an invisible synthetic profile and is never written to a church's people roll.
export const authApi = new Hono();
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

type Claim = { workosUserId: string; email: string | null };

/** Verify a WorkOS bearer token, returning the claims CCOS acts on. */
async function claimsOf(c: { req: { header: (name: string) => string | undefined } }): Promise<Claim | null> {
  const clientId = process.env["WORKOS_CLIENT_ID"]?.trim().replace(/^['"]|['"]$/g, "");
  const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token || !clientId) return null;
  try {
    jwks ??= createRemoteJWKSet(new URL(`https://api.workos.com/sso/jwks/${clientId}`));
    const { payload } = await jwtVerify(token, jwks, { issuer: "https://api.workos.com", algorithms: ["RS256"] });
    if (payload["client_id"] !== clientId || !payload.sub) return null;
    const email = typeof payload["email"] === "string" ? payload["email"] : null;
    return { workosUserId: payload.sub, email };
  } catch {
    return null;
  }
}

authApi.use("/*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });
authApi.onError((error, c) => {
  // A silent 503 hides the real fault from the Cloudflare log, which is how a
  // crashing cookie helper reached visitors as "try again" with no trace.
  console.error("[authApi]", error);
  return c.json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);
});
const generic = "Invalid email, password, or church access.";

/**
 * Cookie flags for a session.
 *
 * Behind a reverse proxy the request reaches us over plain http even when the
 * visitor is on https, so the forwarded protocol has to be believed.
 *
 * When the page and the API share one site (`coss.life` and `api.coss.life`) the
 * session is first-party, and a plain `SameSite=Lax` cookie is the one every
 * browser keeps. A cross-site caller — an embedded preview on `lovable.app` — is
 * a third-party request instead, so the cookie needs `None; Secure; Partitioned`.
 */
function cookieOptions(c: { req: { url: string; header: (name: string) => string | undefined } }) {
  const isHttps = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() === "https" || new URL(c.req.url).protocol === "https:";
  if (!isHttps) return { httpOnly: true, secure: false, sameSite: "Lax" as const, path: "/" };
  // Hono's `header()` reads `this.raw`, so it has to keep its request. Handing the
  // bare method over loses `this` and throws "undefined is not an object", which
  // crashed every successful sign-in and every sign-out at the moment the cookie
  // was written. Wrap it so the call stays attached.
  if (sameSiteRequest(c.req.url, (name) => c.req.header(name))) return { httpOnly: true, secure: true, sameSite: "Lax" as const, path: "/" };
  // `Partitioned` (CHIPS) keeps a third-party cookie usable when the browser
  // isolates it per top-level site, which is what an embedded preview does.
  // It is only valid next to `Secure`, so it rides with https.
  return { httpOnly: true, secure: true, sameSite: "None" as const, path: "/", partitioned: true };
}
async function digest(value: string) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map(b => b.toString(16).padStart(2, "0")).join(""); }
async function limited(id: string) {
  const db = await getDb(); const now = Math.floor(Date.now() / 1000);
  const [row] = await db.select().from(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
  return Boolean(row && loginBlocked(row.attempts, row.expiresAt, now));
}
async function failed(id: string, churchId: string | null) {
  const db = await getDb(); const now = Math.floor(Date.now() / 1000);
  await db.insert(churchAuthThrottle).values({ id, churchId, attempts: 1, expiresAt: now + LOGIN_WINDOW_SECONDS }).onConflictDoUpdate({ target: churchAuthThrottle.id, set: { attempts: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.attempts} + 1 else 1 end`, expiresAt: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.expiresAt} else ${now + LOGIN_WINDOW_SECONDS} end` } });
}

// Public: the platform tier labels, so a page can name them before signing in.
/** GET /api/auth/platform-roles — the platform tier labels the portal shows. */
authApi.get("/platform-roles", (c) => c.json({ roles: platformRoles.map((role) => ({ role, label: platformRoleLabels[role] })) }));

authApi.get("/domain", async c => {
  // The worker answers for every church address, so the app names the church
  // host explicitly. A live request header always wins over that hint.
  const host = extractHost({
    forwardedHost: c.req.header("x-forwarded-host") ?? c.req.query("host") ?? null,
    host: c.req.header("host"),
    url: c.req.url,
  });
  if (!host.customDomain && !host.subdomainSlug) {
    // The platform's own host: no tenant, so the page asks for a church address.
    return c.json(null);
  }
  const db = await getDb();
  const brand = { id: churches.id, slug: churches.slug, name: churches.name, logoUrl: churches.logoUrl, logoDarkUrl: churches.logoDarkUrl, logoIconUrl: churches.logoIconUrl, faviconUrl: churches.faviconUrl, appleTouchIconUrl: churches.appleTouchIconUrl, primaryColor: churches.primaryColor, accentColor: churches.accentColor, sidebarStyle: churches.sidebarStyle, borderRadius: churches.borderRadius, tagline: churches.tagline, enabledModules: churches.enabledModules, welcomeMessage: churches.welcomeMessage, serviceTimes: churches.serviceTimes, campusAddress: churches.campusAddress, contactPhone: churches.contactPhone, givingUrl: churches.givingUrl };

  if (host.customDomain) {
    // A church's own domain resolves only once its DNS and certificate are live.
    const [church] = await db.select(brand).from(churches).where(and(eq(churches.customDomain, host.customDomain), eq(churches.status, "active"), eq(churches.dnsStatus, "verified")));
    return c.json(church ? { ...church, enabledModules: parseEnabledModules(church.enabledModules) } : null);
  }

  // A free `<slug>.<platform domain>` subdomain resolves by slug, so no church name is typed.
  const [church] = await db.select(brand).from(churches).where(and(eq(churches.slug, host.subdomainSlug ?? ""), eq(churches.status, "active")));
  return c.json(church ? { ...church, enabledModules: parseEnabledModules(church.enabledModules) } : null);
});

authApi.get("/churches/:slug", async c => {
  const db = await getDb(); const slug = c.req.param("slug").toLowerCase();
  const [church] = await db.select({ id: churches.id, slug: churches.slug, name: churches.name, logoUrl: churches.logoUrl, logoDarkUrl: churches.logoDarkUrl, logoIconUrl: churches.logoIconUrl, faviconUrl: churches.faviconUrl, appleTouchIconUrl: churches.appleTouchIconUrl, primaryColor: churches.primaryColor, accentColor: churches.accentColor, sidebarStyle: churches.sidebarStyle, borderRadius: churches.borderRadius, tagline: churches.tagline, welcomeMessage: churches.welcomeMessage, serviceTimes: churches.serviceTimes, campusAddress: churches.campusAddress, contactPhone: churches.contactPhone, givingUrl: churches.givingUrl }).from(churches).where(and(eq(churches.slug, slug), eq(churches.status, "active")));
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
  // The per-church counter names its church; the IP counter is platform-wide, so
  // it stays unowned and no tenant purge ever removes it.
  await failed(throttleId, churchId); await failed(ipId, null);
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId));
  if (!church) return c.json({ error: generic }, 401);
  // A suspended or archived church is shut on purpose, so it says why instead of
  // pretending the password was wrong.
  const closed = churchClosedMessage(church.status as ChurchStatus);
  if (closed) return c.json({ error: closed }, 403);
  if (church.status !== "active") return c.json({ error: generic }, 401);
  // Check 1: a church staff person for this tenant.
  const [person] = await db.select().from(people).where(and(eq(people.churchId, churchId), eq(people.email, email), eq(people.status, "active")));
  // Check 2: a platform operator. They hold no tenant row by design, so the
  // people lookup above must never be the only gate.
  const [operator] = person
    ? []
    : await db.select().from(platformUsers).where(and(eq(platformUsers.email, email), eq(platformUsers.status, "active"), eq(platformUsers.platformRole, "owner")));
  const result = await authenticatePassword(email, password);
  const user = result.ok ? result.data.user : null;
  // A correct password is the credential, so the verification flag never refuses one:
  // an identity the church created headlessly is deliberately never mailed a
  // confirmation link, which leaves `email_verified` false on a good account. That
  // flag used to lock a real admin out of her own church with the right password.
  if (!user || user.email.toLowerCase() !== email) return c.json({ error: generic }, 401);
  if (user.email_verified !== true) await updateWorkosUserProfile(user.id, {}).catch(() => undefined);
  if (!person && !operator) return c.json({ error: generic }, 401);
  // A link that drifted to an older identity for the same address used to refuse a
  // correct password for good. The row adopts the identity that really signed in.
  if (person && person.workosUserId && person.workosUserId !== user.id) {
    person.workosUserId = user.id;
    await db.update(people).set({ workosUserId: user.id }).where(and(eq(people.id, person.id), eq(people.churchId, churchId)));
  }
  if (operator && operator.workosUserId && operator.workosUserId !== user.id) return c.json({ error: generic }, 401);
  // A request made on one church's own domain may only sign that church in, so a
  // visitor on church-a.com cannot post church-b's id. This runs after the
  // password check, so a wrong domain never tells anyone whether the address is
  // a real owner, and a platform owner is deliberately exempt: their authority
  // is above every tenant, so any church portal must accept them.
  if (!operator) {
    const host = extractHost({ forwardedHost: c.req.header("x-forwarded-host"), host: c.req.header("host"), url: c.req.url });
    if (host.customDomain || host.subdomainSlug) {
      const byDomain = host.customDomain
        ? await db.select({ id: churches.id }).from(churches).where(and(eq(churches.customDomain, host.customDomain), eq(churches.status, "active")))
        : await db.select({ id: churches.id }).from(churches).where(and(eq(churches.slug, host.subdomainSlug ?? ""), eq(churches.status, "active")));
      const [domainChurch] = byDomain;
      if (!domainChurch || domainChurch.id !== church.id) return c.json({ error: "Invalid organization domain credentials." }, 403);
    }
  }
  let sessionToken: string;
  if (operator) {
    sessionToken = await issueChurchSession({ kind: "platform", operator: { ...operator, workosUserId: user.id }, churchId });
  } else {
    if (!person) return c.json({ error: generic }, 401);
    if (!person.workosUserId) await db.update(people).set({ workosUserId: user.id }).where(and(eq(people.id, person.id), eq(people.churchId, churchId)));
    sessionToken = await issueChurchSession({ kind: "person", record: { ...person, workosUserId: user.id } });
  }
  setCookie(c, sessionCookieName, sessionToken, { ...cookieOptions(c), maxAge: SESSION_SECONDS });
  await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, throttleId));
  await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, ipId));
  await writeAudit({ actor: operator?.id ?? person?.id ?? "unknown", action: "create", entity: "auth_session", entityId: operator?.id ?? person?.id ?? "unknown", churchId, summary: `${operator ? `${operator.fullName} (Platform Owner)` : person?.fullName ?? "Someone"} signed in` }).catch(() => undefined);
  // The token is returned as well as set as a cookie: a blocked cookie in an
  // embedded preview still leaves the client a usable session.
  return c.json({ ok: true, token: sessionToken });
});

/**
 * The church object a signed-in page receives, plus its own wording.
 *
 * One function keeps the synthetic platform profile and the real church person
 * in step: a field added here reaches both, so the shell never paints half a
 * brand. `parseEnabledModules` and `parseTerminology` read the JSON columns.
 */
function signedInChurch(church: typeof churches.$inferSelect): { church: ChurchBrand; terminology: ChurchTerminology } {
  // The two stored style columns are plain text, so they are narrowed to the
  // unions the browser validates against; an unknown value falls back to default.
  const sidebarStyle = church.sidebarStyle === "brand" || church.sidebarStyle === "dark" ? church.sidebarStyle : "light";
  const borderRadius = church.borderRadius === "compact" || church.borderRadius === "rounded" || church.borderRadius === "smooth" ? church.borderRadius : "standard";
  return {
    church: {
      id: church.id, slug: church.slug, name: church.name,
      logoUrl: church.logoUrl, logoDarkUrl: church.logoDarkUrl, logoIconUrl: church.logoIconUrl,
      faviconUrl: church.faviconUrl, appleTouchIconUrl: church.appleTouchIconUrl,
      primaryColor: church.primaryColor, accentColor: church.accentColor,
      sidebarStyle, borderRadius, tagline: church.tagline,
      enabledModules: parseEnabledModules(church.enabledModules),
    },
    terminology: parseTerminology(church.terminologyConfig),
  };
}

/**
 * GET /api/auth/me — who is signed in.
 * Platform operators come back as a synthetic profile with `tenant: false`;
 * nothing is written to any church's people table to answer this.
 */
authApi.get("/me", async c => {
  c.header("Cache-Control", "no-store");
  const churchId = c.req.query("churchId") ?? c.req.header("x-ccos-church") ?? undefined;
  const session = await verifyChurchSession(sessionTokenFrom(c.req.raw));

  if (session) {
    const { church, person } = session;
    if (session.isPlatform) {
      // A platform owner session: root access, and no tenant permission reads.
      return c.json({ authenticated: true, user: { id: person.id, churchId: church.id, email: person.email, name: person.fullName, title: person.title, role: person.title, roleSlug: person.roleSlug, platformRole: person.platformRole ?? "owner", ...signedInChurch(church), permissions: platformOwnerMatrix() } } satisfies AuthState);
    }
    const { permissions, roleName } = await personPermissionSnapshot(session.church.id, session.person.id);
    return c.json({ authenticated: true, user: { id: person.id, churchId: church.id, email: person.email, name: person.fullName, title: person.title, role: roleName, roleSlug: person.roleSlug, platformRole: null, ...signedInChurch(church), permissions } } satisfies AuthState);
  }
  // The console is a platform property and lives on the platform root. On a
  // church host — a free subdomain or a church's own domain — a console cookie
  // must not answer: reporting `tier: "platform"` there is what carried the
  // church's visitor off to /dev, on the church's own address. A developer who
  // wants the console opens it at the platform's own address.
  const host = extractHost({ forwardedHost: c.req.header("x-forwarded-host"), host: c.req.header("host"), url: c.req.url });
  if (servesDeveloperConsole(host)) {
    const staff = await getDevStaff(getCookie(c, devCookieName));
    if (staff) return c.json({ authenticated: true, tier: "platform", platformRole: staff.platformRole, roleSlug: `platform-${staff.platformRole}`, profile: platformProfile(staff) });
  }
  const claim = await claimsOf(c);
  if (!claim) return c.json({ authenticated: false, developer: false } satisfies AuthState);
  const identity = await resolveIdentity({ workosUserId: claim.workosUserId, email: claim.email, churchId: churchId ?? null });
  if (!identity) return c.json({ error: "No CCOS profile matches this sign-in." }, 403);
  if (identity.tier === "platform") {
    // Same rule as the console cookie: a platform identity signed in on a church
    // address is a guest there, never the platform console.
    if (!servesDeveloperConsole(host)) return c.json({ authenticated: false, developer: false } satisfies AuthState);
    return c.json({ authenticated: true, tier: "platform", platformRole: identity.profile.platformRole, roleSlug: identity.profile.roleSlug, profile: identity.profile });
  }
  return c.json({
    authenticated: true,
    tier: "tenant",
    platformRole: null,
    roleSlug: identity.roleSlug,
    profile: { id: identity.personId, churchId: identity.churchId, fullName: identity.fullName, email: claim.email, tenant: true, synthetic: false },
  });
});

/**
 * POST /api/auth/forgot-password — ask for a reset link.
 *
 * Public by design: the whole point is that the person cannot sign in. The
 * answer is the same sentence whether or not the address belongs to an account,
 * so this endpoint cannot be used to learn who works at a church.
 */
const forgotPasswordSchema = z.object({ churchId: z.string().min(1), email: z.string().min(1) });
const resetPasswordSchema = z.object({ token: z.string().min(1), newPassword: z.string().min(1) });

authApi.post("/forgot-password", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = forgotPasswordSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Enter your email address." }, 400);
  const { requestPasswordReset } = await import("@/features/password-reset/password-reset.server");
  const answer = await requestPasswordReset({
    churchId: parsed.data.churchId,
    email: parsed.data.email,
    ip: c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "",
    userAgent: c.req.header("User-Agent") ?? "",
  });
  return c.json(answer.body, answer.status);
});

/**
 * POST /api/auth/reset-password — redeem the emailed link for a new password.
 * The token is single-use and short-lived; every device of that person is then
 * signed out, which is the whole reason this flow exists.
 */
authApi.post("/reset-password", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = resetPasswordSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Enter your new password." }, 400);
  const { resetForgottenPassword } = await import("@/features/password-reset/password-reset.server");
  const answer = await resetForgottenPassword({
    token: parsed.data.token,
    newPassword: parsed.data.newPassword,
    ip: c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "",
    userAgent: c.req.header("User-Agent") ?? "",
  });
  return c.json(answer.body, answer.status);
});

authApi.post("/logout", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const session = await verifyChurchSession(sessionTokenFrom(c.req.raw));
  if (session) { const db = await getDb(); await db.delete(churchAuthSessions).where(and(eq(churchAuthSessions.id, session.claims.jti), eq(churchAuthSessions.churchId, session.claims.churchId))); await writeAudit({ actor: session.person.id, action: "delete", entity: "auth_session", entityId: session.person.id, churchId: session.church.id, summary: `${session.person.fullName} signed out` }).catch(() => undefined); }
  deleteCookie(c, sessionCookieName, cookieOptions(c));
  return c.json({ ok: true });
});
