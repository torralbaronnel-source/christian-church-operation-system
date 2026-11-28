import { z } from "zod";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churchAuthThrottle, churchLandingPages, churches, people, platformUsers } from "@/lib/schema";
import { loginSchema, selectChurchSchema, hubSeatsSchema, switchChurchSchema, redeemHandoffSchema, SESSION_SECONDS, LOGIN_WINDOW_SECONDS, loginBlocked, parseEnabledModules, parseTerminology, sameOrigin, sameSiteRequest, type AuthState, type ChurchBrand, type ChurchTerminology } from "@/lib/auth-directory";
import { churchClosedMessage, type ChurchStatus } from "@/lib/church-directory";
import { authenticatePassword, updateWorkosUserProfile } from "@/lib/workos.server";
import { hubSeatsFor, issueChurchSession, issuePersonSession, issueSelectionTicket, issueSwitchHandoff, membershipsFor, platformProfile, platformRoleLabels, platformRoles, readSelectionTicket, readSwitchHandoff, resolveIdentity, sessionCookieName, sessionTokenFrom, verifyChurchSession } from "@/lib/auth-session.server";
import { platformDomain } from "@/lib/platform-domain";
import { personPermissionSnapshot } from "@/features/permissions/permissions.server";
import { platformOwnerMatrix } from "@/features/permissions/permissions-directory";
import { writeAudit } from "@/features/audit-log/audit.server";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { extractHost, servesDeveloperConsole } from "@/lib/host-resolution";
import { forgotPasswordInputSchema, resetPasswordInputSchema } from "@/schemas/auth.schema";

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
// Shown on the Church Hub when a login used to hold a seat and no longer does. It
// names no church on purpose: what the person once had is not ours to reveal.
const noSeatMessage = "This login no longer has a seat in any church. Ask your church admin to restore access.";

/** The church a request's own address names, or null on the platform's own host. */
async function churchIdForHost(host: ReturnType<typeof extractHost>) {
  if (!host.customDomain && !host.subdomainSlug) return null;
  const db = await getDb();
  const [row] = host.customDomain
    ? await db.select({ id: churches.id }).from(churches).where(and(eq(churches.customDomain, host.customDomain), eq(churches.status, "active")))
    : await db.select({ id: churches.id }).from(churches).where(and(eq(churches.slug, host.subdomainSlug ?? ""), eq(churches.status, "active")));
  return row?.id ?? null;
}

/** The address a church's own portal lives on. */
function churchPortalUrl(slug: string, customDomain: string | null) {
  return `https://${customDomain?.trim() || `${slug}.${platformDomain()}`}`;
}

/**
 * The page a switch pass is claimed on.
 *
 * The pass rides in the address fragment, which no server ever receives and no
 * referrer ever carries, and the receiving page trades it for a first-party
 * cookie on the church's own address.
 */
function switchLandingUrl(slug: string, customDomain: string | null, code: string) {
  return `${churchPortalUrl(slug, customDomain)}/login#switch=${encodeURIComponent(code)}`;
}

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

  // Whether this church has a public page to show at all. The browser decides
  // between the church page and the sign-in screen, and it cannot read the
  // table itself. No row yet means the starter page, which counts as published —
  // the same rule the public landing-page endpoint already applies.
  const landingPagePublished = async (churchId: string): Promise<boolean> => {
    const [row] = await db
      .select({ isPublished: churchLandingPages.isPublished })
      .from(churchLandingPages)
      .where(eq(churchLandingPages.churchId, churchId))
      .limit(1);
    return row ? row.isPublished === 1 : true;
  };

  if (host.customDomain) {
    // A church's own domain resolves only once its DNS and certificate are live.
    const [church] = await db.select(brand).from(churches).where(and(eq(churches.customDomain, host.customDomain), eq(churches.status, "active"), eq(churches.dnsStatus, "verified")));
    if (!church) return c.json(null);
    return c.json({ ...church, enabledModules: parseEnabledModules(church.enabledModules), landingPagePublished: await landingPagePublished(church.id) });
  }

  // A free `<slug>.<platform domain>` subdomain resolves by slug, so no church name is typed.
  const [church] = await db.select(brand).from(churches).where(and(eq(churches.slug, host.subdomainSlug ?? ""), eq(churches.status, "active")));
  if (!church) return c.json(null);
  return c.json({ ...church, enabledModules: parseEnabledModules(church.enabledModules), landingPagePublished: await landingPagePublished(church.id) });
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
  const { email, password } = parsed.data;
  const db = await getDb();
  // A church's own address names its church. On the platform's own address the
  // form may name one, or name none and let the identity's own rolls answer —
  // which is what lets one person with two churches sign in once.
  const host = extractHost({ forwardedHost: c.req.header("x-forwarded-host"), host: c.req.header("host"), url: c.req.url });
  const churchId = parsed.data.churchId ?? (await churchIdForHost(host)) ?? "";
  const throttleId = await digest(`${churchId}|${email}`);
  const ipId = await digest(`ip|${c.req.header("CF-Connecting-IP") ?? "local"}`);
  if (await limited(throttleId) || await limited(ipId)) return c.json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  // The per-church counter names its church; the IP counter is platform-wide, so
  // it stays unowned and no tenant purge ever removes it.
  await failed(throttleId, churchId || null); await failed(ipId, null);
  const result = await authenticatePassword(email, password);
  const user = result.ok ? result.data.user : null;
  // A correct password is the credential, so the verification flag never refuses one:
  // an identity the church created headlessly is deliberately never mailed a
  // confirmation link, which leaves `email_verified` false on a good account. That
  // flag used to lock a real admin out of her own church with the right password.
  if (!user || user.email.toLowerCase() !== email) return c.json({ error: generic }, 401);
  if (user.email_verified !== true) await updateWorkosUserProfile(user.id, {}).catch(() => undefined);

  // No church named: answer which churches this identity may enter.
  //
  // One membership signs straight in, which is the common case and keeps the old
  // one-step flow. Two or more hand back a short-lived ticket instead of a session,
  // because a session has to belong to exactly one church; the picker trades it for
  // one through `/select-church`, which re-reads the roll before trusting it.
  if (!churchId) {
    const memberships = await membershipsFor(user.id, email);
    if (memberships.length === 0) return c.json({ error: generic }, 401);
    if (memberships.length > 1) {
      const ticket = await issueSelectionTicket(user.id, email);
      await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, throttleId));
      await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, ipId));
      return c.json({ status: "requires_selection", ticket, churches: memberships });
    }
    const only = memberships[0]!;
    const [person] = await db.select().from(people).where(and(eq(people.churchId, only.churchId), eq(people.email, email), eq(people.status, "active")));
    const [onlyChurch] = await db.select().from(churches).where(and(eq(churches.id, only.churchId), eq(churches.status, "active")));
    if (!person || !onlyChurch) return c.json({ error: generic }, 401);
    if ((person.workosUserId ?? "") !== user.id) {
      await db.update(people).set({ workosUserId: user.id }).where(and(eq(people.id, person.id), eq(people.churchId, only.churchId)));
    }
    const token = await issuePersonSession(person, user.id);
    setCookie(c, sessionCookieName, token, { ...cookieOptions(c), maxAge: SESSION_SECONDS });
    await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, throttleId));
    await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, ipId));
    await writeAudit({ actor: person.id, action: "create", entity: "auth_session", entityId: person.id, churchId: only.churchId, summary: `${person.fullName} signed in` }).catch(() => undefined);
    return c.json({ ok: true, token });
  }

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
  // Check 3: a right password at the wrong door.
  //
  // A shared admin who signs in on her sister church's address used to be told her
  // password was invalid — the one screen that could have helped her, the Church
  // Hub, was unreachable from there. The password is already proved above, so
  // answer with the seats it opens instead of a wall. This is the bug phase 4 of
  // `docs/church-hub.md` exists to fix.
  //
  // What must NOT change: a login with no seat anywhere still gets the identical
  // sentence, byte for byte, with the same status. That is the case the tests pin,
  // because a door that answers differently for a real address and a made-up one
  // hands out which addresses are real.
  if (!person && !operator) {
    const seats = await membershipsFor(user.id, email);
    if (seats.length === 0) return c.json({ error: generic }, 401);
    // Same ticket as the platform host issues, and the same clearing of the
    // attempt counter: the password was right, so nothing about it was a failure.
    const ticket = await issueSelectionTicket(user.id, email);
    await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, throttleId));
    await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, ipId));
    return c.json({ status: "requires_selection", ticket, churches: seats });
  }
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
 * GET /api/auth/my-churches — every church this signed-in identity may enter.
 *
 * This powers the switcher. It reads the rolls by the session's own email, so a
 * church is listed only when that church really holds an active seat for them.
 * A platform operator gets an empty list on purpose: their authority is above
 * every tenant and is exercised in the console, not by hopping between portals.
 */
authApi.get("/my-churches", async c => {
  const session = await verifyChurchSession(sessionTokenFrom(c.req.raw));
  if (!session) return c.json({ error: "Sign in required." }, 401);
  if (session.isPlatform) return c.json({ activeChurchId: session.church.id, memberships: [] });
  const seats = await hubSeatsFor(session.claims.sub, session.person.email);
  return c.json({
    activeChurchId: session.church.id,
    memberships: seats.map(row => ({ ...row, isActive: row.churchId === session.church.id })),
  });
});

/**
 * POST /api/auth/hub-seats — the list a Church Hub puts on screen.
 *
 * The sign-in answer carries its own copy of this list, but that copy dies on a
 * refresh. The ticket is what survives, so this spends it on the same list.
 *
 * It issues no session, sets no cookie and writes no audit row: choosing still
 * goes through `/select-church`, which re-reads the roll before any session is
 * made. The one write is the identity adoption `membershipsFor` already does on
 * sign-in, so a row that never held a link catches up here instead of later.
 */
authApi.post("/hub-seats", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = hubSeatsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "That sign-in expired. Enter your email and password again." }, 401);
  const ticket = await readSelectionTicket(parsed.data.ticket);
  if (!ticket) return c.json({ error: "That sign-in expired. Enter your email and password again." }, 401);
  const seats = await hubSeatsFor(ticket.workosUserId, ticket.email);
  if (seats.length === 0) return c.json({ error: noSeatMessage }, 403);
  return c.json({ churches: seats });
});

/**
 * POST /api/auth/select-church — finish a universal sign-in by choosing a church.
 *
 * The ticket proves only that this person signed in a few minutes ago; it grants
 * nothing. The roll is re-read here, so a seat that was removed in the meantime
 * cannot be entered on the strength of an old ticket. No session is written on
 * this host: the chosen church gets its own session on its own address, claimed
 * through a switch pass, because a cookie belongs to one host.
 */
authApi.post("/select-church", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = selectChurchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Choose the church you want to open." }, 400);
  const ticket = await readSelectionTicket(parsed.data.ticket);
  if (!ticket) return c.json({ error: "That sign-in expired. Enter your email and password again." }, 401);
  const db = await getDb();
  const [person] = await db.select().from(people).where(and(eq(people.churchId, parsed.data.churchId), eq(people.email, ticket.email), eq(people.status, "active")));
  if (!person) return c.json({ error: generic }, 401);
  const [church] = await db.select().from(churches).where(and(eq(churches.id, parsed.data.churchId), eq(churches.status, "active")));
  if (!church) return c.json({ error: generic }, 401);
  if ((person.workosUserId ?? "") !== ticket.workosUserId) {
    await db.update(people).set({ workosUserId: ticket.workosUserId }).where(and(eq(people.id, person.id), eq(people.churchId, church.id)));
  }
  const code = await issueSwitchHandoff({ workosUserId: ticket.workosUserId, personId: person.id, churchId: church.id });
  await writeAudit({ actor: person.id, action: "create", entity: "auth_session", entityId: person.id, churchId: church.id, summary: `${person.fullName} chose ${church.name} at sign-in` }).catch(() => undefined);
  return c.json({ status: "authenticated", redirectUrl: switchLandingUrl(church.slug, church.customDomain, code) });
});

/**
 * POST /api/auth/switch-church — hop to another church without signing in again.
 *
 * The password was proved once; what is proved again is the seat, because that is
 * what may have changed. The answer is a pass for the other church's own address,
 * never a session here: a session for Church B minted on Church A's host would be
 * a cookie that Church B's address never receives, and worse, a sign that a tenant
 * boundary could be crossed from the wrong side.
 */
authApi.post("/switch-church", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = switchChurchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Choose the church you want to open." }, 400);
  const session = await verifyChurchSession(sessionTokenFrom(c.req.raw));
  if (!session) return c.json({ error: "Sign in required." }, 401);
  if (session.isPlatform) return c.json({ error: "The developer console is not a church session. Open the church's own address." }, 403);
  if (parsed.data.targetChurchId === session.church.id) return c.json({ ok: true, alreadyThere: true, targetUrl: null });
  const db = await getDb();
  const [person] = await db.select().from(people).where(and(eq(people.churchId, parsed.data.targetChurchId), eq(people.email, session.person.email), eq(people.status, "active")));
  if (!person) return c.json({ error: "You do not hold a seat in that church." }, 403);
  const [church] = await db.select().from(churches).where(and(eq(churches.id, parsed.data.targetChurchId), eq(churches.status, "active")));
  if (!church) return c.json({ error: "You do not hold a seat in that church." }, 403);
  if ((person.workosUserId ?? "") !== session.claims.sub) {
    await db.update(people).set({ workosUserId: session.claims.sub }).where(and(eq(people.id, person.id), eq(people.churchId, church.id)));
  }
  const code = await issueSwitchHandoff({ workosUserId: session.claims.sub, personId: person.id, churchId: church.id });
  await writeAudit({ actor: session.person.id, action: "update", entity: "auth_session", entityId: session.person.id, churchId: session.church.id, summary: `${session.person.fullName} switched to ${church.name}` }).catch(() => undefined);
  return c.json({ ok: true, targetUrl: switchLandingUrl(church.slug, church.customDomain, code) });
});

/**
 * POST /api/auth/switch-redeem — claim a switch pass on the church's own address.
 *
 * Runs on the target church's host, so the cookie it writes is first-party there.
 * The pass is short-lived, and everything it names is read again: a person or
 * church suspended in the meantime gets nothing. The pass must also be presented
 * on the address it was made for, so one church's tab cannot mint a session that
 * belongs to another.
 */
authApi.post("/switch-redeem", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = redeemHandoffSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "That church switch expired. Sign in again." }, 401);
  const pass = await readSwitchHandoff(parsed.data.code);
  if (!pass) return c.json({ error: "That church switch expired. Sign in again." }, 401);
  const db = await getDb();
  const [person] = await db.select().from(people).where(and(eq(people.id, pass.personId), eq(people.churchId, pass.churchId), eq(people.status, "active")));
  const [church] = await db.select().from(churches).where(and(eq(churches.id, pass.churchId), eq(churches.status, "active")));
  if (!person || !church) return c.json({ error: "That church switch expired. Sign in again." }, 401);
  const host = extractHost({ forwardedHost: c.req.header("x-forwarded-host"), host: c.req.header("host"), url: c.req.url });
  if (host.customDomain || host.subdomainSlug) {
    const hostChurchId = await churchIdForHost(host);
    if (!hostChurchId || hostChurchId !== church.id) return c.json({ error: "That pass belongs to another church." }, 403);
  }
  if ((person.workosUserId ?? "") !== pass.workosUserId) {
    await db.update(people).set({ workosUserId: pass.workosUserId }).where(and(eq(people.id, person.id), eq(people.churchId, church.id)));
  }
  const token = await issuePersonSession({ ...person, workosUserId: pass.workosUserId }, pass.workosUserId);
  setCookie(c, sessionCookieName, token, { ...cookieOptions(c), maxAge: SESSION_SECONDS });
  await writeAudit({ actor: person.id, action: "create", entity: "auth_session", entityId: person.id, churchId: church.id, summary: `${person.fullName} entered ${church.name} by switching church` }).catch(() => undefined);
  return c.json({ ok: true, token });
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


authApi.post("/forgot-password", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const parsed = forgotPasswordInputSchema.safeParse(await c.req.json().catch(() => null));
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
  const parsed = resetPasswordInputSchema.safeParse(await c.req.json().catch(() => null));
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
