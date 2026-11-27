import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { getCookie, getRequest } from "@tanstack/react-start/server";
import { getDb } from "./db.server";
import { churchAuthSessions, churchRelationships, churches, people, platformUsers } from "./schema";
import { SESSION_SECONDS, SELECTION_TICKET_SECONDS, SWITCH_HANDOFF_SECONDS, orderHubSeats, sessionClaimsSchema, sameOrigin, tenantMatches, type HubSeat, type Membership, type PlatformTier, type SessionPerson } from "./auth-directory";
import { platformDomain } from "./platform-domain";
import { devCookieName, getDevStaff } from "./dev-access.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import { organizationAccessMessage } from "@/features/permissions/organization-access-directory";
import { organizationReach, siblingChurchIds } from "@/features/permissions/organization-access.server";
import { demoChurchId as DEMO_CHURCH_ID } from "./demo-church";
import type { PermissionAction } from "@/features/permissions/permissions-directory";
export const sessionCookieName = "ccos_session";
function key() { const value = process.env["CCOS_SESSION_SECRET"]; if (!value) throw new Error("Sign-in is not configured."); return new TextEncoder().encode(value); }
function isPlatformTier(value: unknown): value is PlatformTier { return value === "owner" || value === "admin" || value === "moderator"; }

/**
 * A session belongs to either a church staff person or a platform operator.
 * A platform operator is never inserted into a church's people roll.
 */
export type SessionSubject =
  | { kind: "person"; record: typeof people.$inferSelect }
  | { kind: "platform"; operator: typeof platformUsers.$inferSelect; churchId: string };

function subjectFields(subject: SessionSubject) {
  if (subject.kind === "platform") {
    const operator = subject.operator;
    if (!operator.workosUserId || operator.status !== "active") throw new Error("Active platform operator required.");
    return { personId: operator.id, churchId: subject.churchId, workosUserId: operator.workosUserId, isPlatform: true };
  }
  const person = subject.record;
  if (!person.workosUserId || !person.churchId || person.status !== "active") throw new Error("Active church assignment required.");
  return { personId: person.id, churchId: person.churchId, workosUserId: person.workosUserId, isPlatform: false };
}

export async function issueChurchSession(subject: SessionSubject) {
  const { personId, churchId, workosUserId, isPlatform } = subjectFields(subject);
  const id = crypto.randomUUID(); const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = await new SignJWT({ personId, churchId, isPlatform }).setProtectedHeader({ alg: "HS256" }).setSubject(workosUserId).setJti(id).setIssuer("ccos").setAudience("church-portal").setIssuedAt().setExpirationTime(expiresAt).sign(key());
  const db = await getDb();
  await db.insert(churchAuthSessions).values({ id, churchId, personId, workosUserId, expiresAt, isPlatform });
  return token;
}

/** The church a membership card links to: the free subdomain, or the church's own. */
function churchDomain(slug: string, customDomain: string | null): string {
  return customDomain?.trim() || `${slug}.${platformDomain()}`;
}

/**
 * Every church one identity may enter.
 *
 * The lookup is by email, not by a stored WorkOS id, because a person can be put
 * on a second church's roll before they ever sign in there — that row has no
 * identity link yet, and matching on the id alone would hide the church from the
 * picker and strand the person on one tenant forever.
 *
 * Only active people rows on active churches count: a suspended church or a
 * suspended person is not an invitation to walk in.
 */
export async function membershipsFor(workosUserId: string, email: string): Promise<Membership[]> {
  const address = email.trim().toLowerCase();
  if (!address) return [];
  const db = await getDb();
  const rows = await db
    .select({
      personId: people.id,
      workosUserId: people.workosUserId,
      roleSlug: people.roleSlug,
      title: people.title,
      churchId: churches.id,
      name: churches.name,
      slug: churches.slug,
      logoUrl: churches.logoUrl,
      customDomain: churches.customDomain,
    })
    .from(people)
    .innerJoin(churches, eq(churches.id, people.churchId))
    .where(and(eq(people.email, address), eq(people.status, "active"), eq(churches.status, "active")));
  // A row that never held an identity link adopts the one that just proved the
  // address, so the next sign-in needs no second guess. A row whose link is still
  // empty costs one update; a row already pointing here costs nothing.
  await Promise.all(
    rows
      .filter((row) => (row.workosUserId ?? "") !== workosUserId)
      .map((row) =>
        db
          .update(people)
          .set({ workosUserId })
          .where(and(eq(people.id, row.personId), eq(people.churchId, row.churchId))),
      ),
  );
  return rows.map((row) => ({
    churchId: row.churchId,
    name: row.name,
    slug: row.slug,
    roleTitle: row.title?.trim() || prettyRole(row.roleSlug),
    roleSlug: row.roleSlug,
    logoUrl: row.logoUrl,
    domain: churchDomain(row.slug, row.customDomain),
    isActive: false,
  }));
}

/**
 * The Church Hub's list: every seat this identity opens, the mother first, and
 * when each was last opened.
 *
 * One read, so the Hub screen and the API cannot disagree about what a login may
 * enter. Two facts are added here and nowhere else:
 *
 * - **The mother church** comes from `church_relationships`, never from a
 *   request, so no browser can promote a church by naming it.
 * - **Last opened** comes from the session table, not the audit trail: audit rows
 *   are pruned after 15 days, which would blank the line for an occasional user.
 */
export async function hubSeatsFor(workosUserId: string, email: string): Promise<HubSeat[]> {
  const memberships = await membershipsFor(workosUserId, email);
  if (memberships.length === 0) return [];
  const db = await getDb();
  const seatIds = memberships.map(row => row.churchId);
  const links = await db
    .select({ parentChurchId: churchRelationships.parentChurchId })
    .from(churchRelationships)
    .where(and(inArray(churchRelationships.childChurchId, seatIds), eq(churchRelationships.relationshipType, "mother-daughter"), eq(churchRelationships.status, "active")));
  const motherIds = new Set(links.map(link => link.parentChurchId));
  const seen = await db
    .select({ churchId: churchAuthSessions.churchId, lastOpenedAt: sql<string>`max(${churchAuthSessions.createdAt})` })
    .from(churchAuthSessions)
    .where(and(eq(churchAuthSessions.workosUserId, workosUserId), inArray(churchAuthSessions.churchId, seatIds)))
    .groupBy(churchAuthSessions.churchId);
  const lastOpened = new Map(seen.map(row => [row.churchId, row.lastOpenedAt]));
  return orderHubSeats(
    memberships.map(row => ({ ...row, isMother: motherIds.has(row.churchId), lastOpenedAt: lastOpened.get(row.churchId) ?? null })),
  );
}

/** "senior-pastor" reads as "Senior Pastor" when no title was typed. */
function prettyRole(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ") || "Member";
}

/**
 * A short-lived proof that this person signed in, waiting only on a church choice.
 * It carries no password and grants no access by itself: `/select-church` still
 * re-reads the roll before any session is issued.
 */
export async function issueSelectionTicket(workosUserId: string, email: string) {
  return new SignJWT({ email: email.trim().toLowerCase(), purpose: "church-selection" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(workosUserId)
    .setIssuer("ccos")
    .setAudience("church-selection")
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SELECTION_TICKET_SECONDS)
    .sign(key());
}

/** Read a selection ticket, or nothing when it is absent, forged or expired. */
export async function readSelectionTicket(token: string | null | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "ccos", audience: "church-selection", algorithms: ["HS256"] });
    if (payload["purpose"] !== "church-selection" || !payload.sub) return null;
    const email = typeof payload["email"] === "string" ? payload["email"] : "";
    return email ? { workosUserId: payload.sub, email } : null;
  } catch {
    return null;
  }
}

/**
 * A one-time pass for the moment a signed-in person hops to their other church.
 *
 * A session cookie belongs to one host, so the new church's tab cannot inherit it.
 * This pass is handed over in the address fragment (never sent to a server and
 * never in a referrer) and is traded for a first-party cookie on the target host.
 */
export async function issueSwitchHandoff(params: { workosUserId: string; personId: string; churchId: string }) {
  return new SignJWT({ personId: params.personId, churchId: params.churchId, purpose: "church-switch" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(params.workosUserId)
    .setIssuer("ccos")
    .setAudience("church-switch")
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SWITCH_HANDOFF_SECONDS)
    .sign(key());
}

/** Read a switch pass, or nothing when it is absent, forged or expired. */
export async function readSwitchHandoff(code: string | null | undefined) {
  if (!code) return null;
  try {
    const { payload } = await jwtVerify(code, key(), { issuer: "ccos", audience: "church-switch", algorithms: ["HS256"] });
    const personId = typeof payload["personId"] === "string" ? payload["personId"] : "";
    const churchId = typeof payload["churchId"] === "string" ? payload["churchId"] : "";
    if (payload["purpose"] !== "church-switch" || !payload.sub || !personId || !churchId) return null;
    return { workosUserId: payload.sub, personId, churchId };
  } catch {
    return null;
  }
}

/** Issue a session for one person of one church, after the caller has re-read the roll. */
export async function issuePersonSession(person: typeof people.$inferSelect, workosUserId: string) {
  return issueChurchSession({ kind: "person", record: { ...person, workosUserId } });
}

/** The synthetic person a platform owner session presents to the portal. */
function platformSessionPerson(operator: typeof platformUsers.$inferSelect, churchId: string): SessionPerson {
  const role: PlatformTier = isPlatformTier(operator.platformRole) ? operator.platformRole : "moderator";
  return { id: operator.id, churchId, workosUserId: operator.workosUserId, email: operator.email, fullName: operator.fullName, title: platformRoleLabels[role], roleSlug: platformRoleSlugs[role], status: "active", platformRole: role };
}

export async function verifyChurchSession(token?: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "ccos", audience: "church-portal", algorithms: ["HS256"] });
    const claims = sessionClaimsSchema.parse(payload); const db = await getDb();
    const [record] = await db.select().from(churchAuthSessions).where(and(eq(churchAuthSessions.id, claims.jti), eq(churchAuthSessions.churchId, claims.churchId), eq(churchAuthSessions.personId, claims.personId), eq(churchAuthSessions.workosUserId, claims.sub), gt(churchAuthSessions.expiresAt, Math.floor(Date.now() / 1000))));
    if (!record) return null;
    const [church] = await db.select().from(churches).where(and(eq(churches.id, claims.churchId), eq(churches.status, "active")));
    if (!church) return null;
    if (claims.isPlatform === true || record.isPlatform) {
      const [operator] = await db.select().from(platformUsers).where(and(eq(platformUsers.id, claims.personId), eq(platformUsers.workosUserId, claims.sub), eq(platformUsers.status, "active")));
      if (!operator) return null;
      return { claims, person: platformSessionPerson(operator, church.id), church, isPlatform: true as const };
    }
    const [person] = await db.select().from(people).where(and(eq(people.id, claims.personId), eq(people.churchId, claims.churchId), eq(people.workosUserId, claims.sub), eq(people.status, "active")));
    return person ? { claims, person: person as SessionPerson, church, isPlatform: false as const } : null;
  } catch { return null; }
}
// ---------------------------------------------------------------------------
// Token transport.
//
// An embedded preview on another site is a third-party context, so browsers can
// drop our SameSite=Lax cookie from same-origin fetches made there. The session
// token therefore travels on two channels: the HttpOnly cookie and an
// `Authorization: Bearer` (or `x-ccos-session`) header. Both are checked, in
// that order, so a blocked cookie can never look like a signed-out user.
// ---------------------------------------------------------------------------

/** The request in flight, if the server runtime has one. */
function candidateRequest(): Request | null {
  try {
    return getRequest();
  } catch {
    return null;
  }
}

/** The session token from a request: cookie first, then header. */
export function sessionTokenFrom(request?: Request | null) {
  let cookieToken: string | undefined;
  try {
    cookieToken = getCookie(sessionCookieName);
  } catch {
    // Outside an in-flight request there is no cookie jar to read.
    cookieToken = undefined;
  }
  if (cookieToken) return cookieToken;
  const headers = request?.headers ?? null;
  if (!headers) return null;
  const authorization = headers.get("authorization") ?? "";
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) return bearer.trim();
  const custom = headers.get("x-ccos-session");
  return custom?.trim() || null;
}

export async function requestIdentity() {
  // Both sessions are read on every request. Reading only the console cookie
  // first let a leftover /dev sign-in hide a signed-in church user, which turned
  // every portal write into "Sign in required." for an admin who had ever opened
  // the console in the same browser.
  const platformStaff = await getDevStaff(getCookie(devCookieName));
  const session = await verifyChurchSession(sessionTokenFrom(candidateRequest()));
  // `developer` still means "the console is the only identity here": with a real
  // church session present, that session decides permissions, so a leftover
  // console sign-in can never widen them.
  return { session, developer: !session && Boolean(platformStaff), platformStaff };
}
export async function requirePortalAccess(churchId: string | null | undefined, resource: string, action: PermissionAction) {
  // The bundled demo church has no row in the database, so any request naming it
  // is refused outright. Its data lives on the device, and a write that
  // reached here would land on a real church instead.
  if (churchId === DEMO_CHURCH_ID) throw new Error("The demo church is stored on this device only.");
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (action !== "read" && action !== "export" && !sameOrigin(getRequest())) throw new Error("Same-origin request required.");
  if (identity.session) {
    if (!tenantMatches(identity.session.claims.churchId, churchId)) {
      // A church is one tenant, but two churches of a centralized organization
      // are one house with two wings. Rather than refusing outright here — which
      // is what kept the two churches strangers — ask the organization whether
      // this person reaches that church, then check the role they hold there.
      const target = churchId?.trim();
      const home = identity.session.claims.churchId;
      if (!target) throw new Error("Cross-church access denied.");
      const reach = await organizationReach({ fromChurchId: home, toChurchId: target, resource });
      if (!reach.allowed) throw new Error(organizationAccessMessage(reach));
      if (identity.session.isPlatform) {
        const person = identity.session.person;
        if (person.platformRole !== "owner") throw new Error("Permission denied.");
        return { churchId: target, person, developer: false };
      }
      const staff = (await siblingChurchIds({ fromChurchId: home, workosUserId: identity.session.claims.sub })).find(
        (row) => row.churchId === target,
      );
      if (!staff) throw new Error("That church has no staff record for you yet.");
      if (await isPlatformOwner(identity.session.person.email)) {
        return { churchId: target, person: identity.session.person, developer: false };
      }
      const decision = await effectivePersonAccess(target, staff.personId, resource, action);
      if (!decision.allowed) throw new Error("Permission denied.");
      return { churchId: target, person: identity.session.person, developer: false };
    }
    if (identity.session.isPlatform) {
      const person = identity.session.person;
      if (person.platformRole !== "owner") throw new Error("Permission denied.");
      return { churchId: person.churchId, person, developer: false };
    }
    if (await isPlatformOwner(identity.session.person.email)) return { churchId: identity.session.person.churchId, person: identity.session.person, developer: false };
    if (!(await effectivePersonAccess(identity.session.person.churchId, identity.session.person.id, resource, action)).allowed) throw new Error("Permission denied.");
    return { churchId: identity.session.person.churchId, person: identity.session.person, developer: false };
  }
  if (identity.platformStaff?.platformRole !== "owner" && action !== "read") throw new Error("Permission denied.");
  if (!churchId) throw new Error("Church ID required.");
  return { churchId, person: null, developer: true };
}

// ---------------------------------------------------------------------------
// Platform tier (owner / admin / moderator).
//
// Platform operators sit above every church tenant. They are resolved from
// `platform_users` and are NEVER looked up in, or written to, a church's people
// roll — that is what keeps church directories clean.
// ---------------------------------------------------------------------------

export type PlatformRole = "owner" | "admin" | "moderator";

export const platformRoles: readonly PlatformRole[] = ["owner", "admin", "moderator"];

export const platformRoleLabels: Record<PlatformRole, string> = {
  owner: "Platform Owner",
  admin: "Platform Admin",
  moderator: "Platform Moderator",
};

/** Role slugs that stand in for each platform tier, matching the role catalog. */
export const platformRoleSlugs: Record<PlatformRole, string> = {
  owner: "platform-owner",
  admin: "platform-admin",
  moderator: "platform-moderator",
};

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && (platformRoles as readonly string[]).includes(value);
}

/** The synthetic profile shown by /me. It is never written to a tenant table. */
export type PlatformProfile = {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string;
  roleSlug: string;
  platformRole: PlatformRole;
  churchId: null;
  tenant: false;
  synthetic: true;
};

export type SessionIdentity =
  | { tier: "platform"; profile: PlatformProfile }
  | { tier: "tenant"; personId: string; churchId: string; fullName: string; roleSlug: string };

export type ActionDecision = { allowed: boolean; reason: string };

const baseEmail = (email: string | null | undefined) => email?.trim().toLowerCase() ?? "";
/** The platform operator behind a WorkOS user id or email, if any. */
export async function findPlatformUser(input: { workosUserId?: string | null | undefined; email?: string | null | undefined }) {
  const db = await getDb();
  const email = baseEmail(input.email);
  const workosUserId = input.workosUserId?.trim() ?? "";
  if (workosUserId) {
    const [row] = await db.select().from(platformUsers).where(eq(platformUsers.workosUserId, workosUserId)).limit(1);
    if (row) return row;
  }
  if (!email) return null;
  const [row] = await db.select().from(platformUsers).where(eq(platformUsers.email, email)).limit(1);
  return row ?? null;
}

/** Is this email a platform operator? Used for the owner bypass. */
export async function isPlatformOwner(email: string | null | undefined) {
  const operator = await findPlatformUser({ email });
  return Boolean(operator && operator.status === "active" && operator.platformRole === "owner");
}

/** An invisible, synthetic profile for a platform operator — no tenant row exists. */
export function platformProfile(row: {
  id: string;
  email: string;
  fullName: string;
  platformRole: string;
}): PlatformProfile {
  const role = isPlatformRole(row.platformRole) ? row.platformRole : "moderator";
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    jobTitle: platformRoleLabels[role],
    roleSlug: platformRoleSlugs[role],
    platformRole: role,
    churchId: null,
    tenant: false,
    synthetic: true,
  };
}

/**
 * Who is signed in, from a WorkOS session payload or the developer console.
 * A platform operator wins over any tenant record, so they never appear twice.
 */
export async function resolveIdentity(input: {
  workosUserId?: string | null | undefined;
  email?: string | null | undefined;
  churchId?: string | null | undefined;
}): Promise<SessionIdentity | null> {
  const operator = await findPlatformUser(input);
  if (operator && operator.status === "active") return { tier: "platform", profile: platformProfile(operator) };
  const email = baseEmail(input.email);
  const churchId = input.churchId?.trim() ?? "";
  if (!email || !churchId) return null;
  const db = await getDb();
  const [person] = await db
    .select()
    .from(people)
    .where(and(eq(people.email, email), eq(people.churchId, churchId), eq(people.status, "active")))
    .limit(1);
  if (!person) return null;
  return { tier: "tenant", personId: person.id, churchId, fullName: person.fullName, roleSlug: person.roleSlug };
}

/**
 * May this actor perform `action` on `resource` in this church?
 * Platform Owners bypass every check; everyone else goes through the role
 * grants, overrides and module-head rules. Deny by default.
 */
export async function requireAction(input: {
  actorEmail?: string | null | undefined;
  actorWorkosUserId?: string | null | undefined;
  actorName?: string | null | undefined;
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
}): Promise<ActionDecision> {
  const operator = await findPlatformUser({ email: input.actorEmail, workosUserId: input.actorWorkosUserId });
  if (operator && operator.status === "active") {
    const role: PlatformRole = isPlatformRole(operator.platformRole) ? operator.platformRole : "moderator";
    if (role === "owner") return { allowed: true, reason: "Platform Owner bypass" };
    // Admins and moderators only hold the platform tools named in their grants.
    if (input.action === "read") return { allowed: true, reason: `${platformRoleLabels[role]} read` };
    return { allowed: false, reason: `${platformRoleLabels[role]} may not ${input.action} church records` };
  }

  const churchId = input.churchId?.trim();
  if (!churchId) return { allowed: false, reason: "No church selected" };
  const db = await getDb();
  const email = baseEmail(input.actorEmail);
  const name = input.actorName?.trim() ?? "";
  const rows = email
    ? await db.select().from(people).where(and(eq(people.email, email), eq(people.churchId, churchId), eq(people.status, "active"))).limit(1)
    : name
      ? await db.select().from(people).where(and(eq(people.fullName, name), eq(people.churchId, churchId), eq(people.status, "active"))).limit(1)
      : [];
  const person = rows[0];
  if (!person) return { allowed: false, reason: "Your account is not on this church's staff roll" };
  const decision = await effectivePersonAccess(churchId, person.id, input.resource, input.action);
  return { allowed: decision.allowed, reason: decision.source };
}
