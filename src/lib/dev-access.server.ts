import { SignJWT, jwtVerify } from 'jose';
import { getCookie, getRequest } from '@tanstack/react-start/server';
import { and, eq, gt } from 'drizzle-orm';
import { getDb } from './db.server';
import { platformAuthSessions, platformUsers } from './schema';
import { sameOrigin } from './auth-directory';
import { canPlatform, platformRoles, type PlatformStaff } from './platform-access';
export const devCookieName = 'ccos_dev_session';
export const DEV_SESSION_SECONDS = 7200;
function key() {
  const value = process.env['CCOS_SESSION_SECRET'];
  if (!value) throw new Error('Staff sign-in is not configured.');
  return new TextEncoder().encode(value);
}
export async function issueDevSession(staff: typeof platformUsers.$inferSelect) {
  const id = crypto.randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + DEV_SESSION_SECONDS;
  const token = await new SignJWT({ scope: 'platform-staff', staffId: staff.id }).setProtectedHeader({ alg: 'HS256' }).setSubject(staff.workosUserId).setJti(id).setIssuer('ccos-dev').setAudience('ccos-console').setIssuedAt().setExpirationTime(expiresAt).sign(key());
  const db = await getDb();
  await db.insert(platformAuthSessions).values({ id, staffId: staff.id, workosUserId: staff.workosUserId, expiresAt });
  return token;
}
export async function getDevSession(token?: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'], issuer: 'ccos-dev', audience: 'ccos-console' });
    if (payload['scope'] !== 'platform-staff' || typeof payload['staffId'] !== 'string' || !payload.jti || !payload.sub) return null;
    const db = await getDb();
    const [session] = await db.select().from(platformAuthSessions).where(and(eq(platformAuthSessions.id, payload.jti), eq(platformAuthSessions.staffId, payload['staffId']), eq(platformAuthSessions.workosUserId, payload.sub), gt(platformAuthSessions.expiresAt, Math.floor(Date.now() / 1000))));
    if (!session) return null;
    const [staff] = await db.select().from(platformUsers).where(and(eq(platformUsers.id, session.staffId), eq(platformUsers.workosUserId, session.workosUserId), eq(platformUsers.status, 'active')));
    if (!staff || !platformRoles.some(role => role === staff.platformRole)) return null;
    return { id: session.id, staff: { id: staff.id, email: staff.email, fullName: staff.fullName, platformRole: staff.platformRole as PlatformStaff['platformRole'] } };
  } catch { return null; }
}
export async function getDevStaff(token?: string | null) { return (await getDevSession(token))?.staff ?? null; }
// Legacy privileged bypasses are owner-only, never "any staff session".
export async function hasDevSession(token?: string) { return (await getDevStaff(token))?.platformRole === 'owner'; }
export async function requireDevAccess(action?: 'read' | 'write' | 'delete' | 'manage-staff') {
  const request = getRequest();
  const staff = await getDevStaff(getCookie(devCookieName));
  if (!staff) throw new Error('Sign in to the developer console first.');
  if (!canPlatform(staff.platformRole, action ?? (request.method === 'GET' ? 'read' : 'write'))) throw new Error('Your platform role does not permit this action.');
  if (request.method !== 'GET' && !sameOrigin(request)) throw new Error('Same-origin request required.');
  return staff;
}
