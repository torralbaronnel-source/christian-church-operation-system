import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt } from "drizzle-orm";
import { getCookie, getRequest } from "@tanstack/react-start/server";
import { getDb } from "./db.server";
import { churchAuthSessions, churches, people, platformUsers } from "./schema";
import { SESSION_SECONDS, sessionClaimsSchema, sameOrigin, tenantMatches } from "./auth-directory";
import { devCookieName, hasDevSession } from "./dev-access.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import type { PermissionAction } from "@/features/permissions/permissions-directory";
export const sessionCookieName = "ccos_session";
function key() { const value = process.env["CCOS_SESSION_SECRET"]; if (!value) throw new Error("Sign-in is not configured."); return new TextEncoder().encode(value); }
export async function issueChurchSession(person: typeof people.$inferSelect) {
  if (!person.workosUserId || !person.churchId || person.status !== "active") throw new Error("Active church assignment required.");
  const id = crypto.randomUUID(); const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = await new SignJWT({ personId: person.id, churchId: person.churchId }).setProtectedHeader({ alg: "HS256" }).setSubject(person.workosUserId).setJti(id).setIssuer("ccos").setAudience("church-portal").setIssuedAt().setExpirationTime(expiresAt).sign(key());
  const db = await getDb();
  await db.insert(churchAuthSessions).values({ id, churchId: person.churchId, personId: person.id, workosUserId: person.workosUserId, expiresAt });
  return token;
}
export async function verifyChurchSession(token?: string) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "ccos", audience: "church-portal", algorithms: ["HS256"] });
    const claims = sessionClaimsSchema.parse(payload); const db = await getDb();
    const [record] = await db.select().from(churchAuthSessions).where(and(eq(churchAuthSessions.id, claims.jti), eq(churchAuthSessions.churchId, claims.churchId), eq(churchAuthSessions.personId, claims.personId), eq(churchAuthSessions.workosUserId, claims.sub), gt(churchAuthSessions.expiresAt, Math.floor(Date.now() / 1000))));
    if (!record) return null;
    const [person] = await db.select().from(people).where(and(eq(people.id, claims.personId), eq(people.churchId, claims.churchId), eq(people.workosUserId, claims.sub), eq(people.status, "active")));
    const [church] = await db.select().from(churches).where(and(eq(churches.id, claims.churchId), eq(churches.status, "active")));
    return person && church ? { claims, person, church } : null;
  } catch { return null; }
}
export async function requestIdentity() {
  const session = await verifyChurchSession(getCookie(sessionCookieName));
  if (session) return { session, developer: false };
  return { session: null, developer: await hasDevSession(getCookie(devCookieName)) };
}
export async function requirePortalAccess(churchId: string | null | undefined, resource: string, action: PermissionAction) {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (action !== "read" && action !== "export" && !sameOrigin(getRequest())) throw new Error("Same-origin request required.");
  if (identity.session) {
    if (!tenantMatches(identity.session.claims.churchId, churchId)) throw new Error("Cross-church access denied.");
    if (await isPlatformOwner(identity.session.person.email)) return { churchId: identity.session.person.churchId, person: identity.session.person, developer: false };
    if (!(await effectivePersonAccess(identity.session.person.churchId, identity.session.person.id, resource, action)).allowed) throw new Error("Permission denied.");
    return { churchId: identity.session.person.churchId, person: identity.session.person, developer: false };
  }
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
