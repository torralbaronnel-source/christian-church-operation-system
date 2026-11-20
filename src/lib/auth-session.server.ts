import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt } from "drizzle-orm";
import { getCookie, getRequest } from "@tanstack/react-start/server";
import { getDb } from "./db.server";
import { churchAuthSessions, churches, people } from "./schema";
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
    if (!(await effectivePersonAccess(identity.session.person.churchId, identity.session.person.id, resource, action)).allowed) throw new Error("Permission denied.");
    return { churchId: identity.session.person.churchId, person: identity.session.person, developer: false };
  }
  if (!churchId) throw new Error("Church ID required.");
  return { churchId, person: null, developer: true };
}