import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt } from "drizzle-orm";
import { getCookie, getRequest } from "@tanstack/react-start/server";
import { getDb } from "./db.server";
import { churchAuthSessions, churches, people, platformUsers } from "./schema";
import { SESSION_SECONDS, sessionClaimsSchema, sameOrigin, tenantMatches, type PlatformTier, type SessionPerson } from "./auth-directory";
import { devCookieName, getDevStaff } from "./dev-access.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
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
    if (!tenantMatches(identity.session.claims.churchId, churchId)) throw new Error("Cross-church access denied.");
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
