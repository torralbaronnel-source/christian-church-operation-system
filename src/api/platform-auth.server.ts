import { z } from 'zod';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/lib/db.server';
import { platformUsers, platformAuthSessions, churchAuthThrottle } from '@/lib/schema';
import { authenticatePassword, findWorkosStaff } from '@/lib/workos.server';
import { sameOrigin, sameSiteRequest, loginBlocked, LOGIN_WINDOW_SECONDS } from '@/lib/auth-directory';
import { staffLoginSchema, platformRoles, canPlatform } from '@/lib/platform-access';
import { devCookieName, DEV_SESSION_SECONDS, getDevSession, issueDevSession } from '@/lib/dev-access.server';
import { writeAudit } from '@/features/audit-log/audit.server';
export const platformAuthApi = new Hono();
platformAuthApi.use('/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });
function options(request: Request) {
  const header = (name: string) => request.headers.get(name) ?? undefined;
  const secure = new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https';
  if (!secure) return { httpOnly: true, secure: false, sameSite: 'Lax' as const, path: '/' };
  // Same site as the app (`coss.life` and `api.coss.life`): a plain Lax cookie is
  // first-party and every browser keeps it. Anything else stays third-party.
  if (sameSiteRequest(request.url, header)) return { httpOnly: true, secure: true, sameSite: 'Lax' as const, path: '/' };
  return { httpOnly: true, secure: true, sameSite: 'None' as const, path: '/', partitioned: true };
}
async function digest(value: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(b => b.toString(16).padStart(2, '0')).join(''); }
platformAuthApi.get('/me', async c => {
  const session = await getDevSession(getCookie(c, devCookieName));
  return c.json({ enforced: true, authenticated: Boolean(session), staff: session?.staff ?? null });
});
platformAuthApi.post('/login', async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: 'Request blocked.' }, 403);
  const parsed = staffLoginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Enter your email and password.' }, 400);
  const { email, password } = parsed.data;
  const db = await getDb(); const now = Math.floor(Date.now() / 1000);
  const ids = [await digest(`platform|${email}`), await digest(`platform-ip|${c.req.header('CF-Connecting-IP') ?? 'local'}`)];
  for (const id of ids) {
    const [row] = await db.select().from(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
    if (row && loginBlocked(row.attempts, row.expiresAt, now)) return c.json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  }
  for (const id of ids) await db.insert(churchAuthThrottle).values({ id, attempts: 1, expiresAt: now + LOGIN_WINDOW_SECONDS }).onConflictDoUpdate({ target: churchAuthThrottle.id, set: { attempts: sql`case when expires_at > ${now} then attempts + 1 else 1 end`, expiresAt: sql`case when expires_at > ${now} then expires_at else ${now + LOGIN_WINDOW_SECONDS} end` } });
  const result = await authenticatePassword(email, password);
  const user = result.ok ? result.data.user : null;
  const [staff] = await db.select().from(platformUsers).where(and(eq(platformUsers.email, email), eq(platformUsers.status, 'active')));
  if (!user || !user.email_verified || user.email.toLowerCase() !== email || !staff || staff.workosUserId !== user.id || !platformRoles.some(role => role === staff.platformRole)) return c.json({ error: 'Invalid email, password, or platform staff access.' }, 401);
  const previous = await getDevSession(getCookie(c, devCookieName));
  if (previous) await db.delete(platformAuthSessions).where(eq(platformAuthSessions.id, previous.id));
  setCookie(c, devCookieName, await issueDevSession(staff), { ...options(c.req.raw), maxAge: DEV_SESSION_SECONDS });
  for (const id of ids) await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
  await writeAudit({ actor: `${staff.fullName} (${staff.id})`, action: 'create', entity: 'platform_session', entityId: staff.id, summary: `${staff.fullName} signed in to the platform console` }).catch(() => undefined);
  return c.json({ ok: true });
});
platformAuthApi.post('/logout', async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: 'Request blocked.' }, 403);
  const session = await getDevSession(getCookie(c, devCookieName));
  if (session) {
    const db = await getDb(); await db.delete(platformAuthSessions).where(eq(platformAuthSessions.id, session.id));
    await writeAudit({ actor: `${session.staff.fullName} (${session.staff.id})`, action: 'delete', entity: 'platform_session', entityId: session.staff.id, summary: `${session.staff.fullName} signed out` }).catch(() => undefined);
  }
  deleteCookie(c, devCookieName, options(c.req.raw));
  return c.json({ ok: true });
});
platformAuthApi.get('/staff', async c => {
  const session = await getDevSession(getCookie(c, devCookieName));
  if (!session || !canPlatform(session.staff.platformRole, 'manage-staff')) return c.json({ error: 'Platform Owner access required.' }, 403);
  const db = await getDb();
  return c.json(await db.select({ id: platformUsers.id, email: platformUsers.email, fullName: platformUsers.fullName, platformRole: platformUsers.platformRole }).from(platformUsers).where(eq(platformUsers.status, 'active')));
});
platformAuthApi.post('/staff', async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: 'Request blocked.' }, 403);
  const session = await getDevSession(getCookie(c, devCookieName));
  if (!session || !canPlatform(session.staff.platformRole, 'manage-staff')) return c.json({ error: 'Platform Owner access required.' }, 403);
  const parsed = z.object({ email: z.string().trim().email().transform(v => v.toLowerCase()), platformRole: z.enum(platformRoles) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Enter a valid email and role.' }, 400);
  // Self-demotion is deliberately refused to keep an owner available.
  if (parsed.data.email === session.staff.email && parsed.data.platformRole !== 'owner') return c.json({ error: 'You cannot remove your own Platform Owner access.' }, 403);
  const result = await findWorkosStaff(parsed.data.email);
  const user = result.ok ? result.data.data.find(user => user.email.toLowerCase() === parsed.data.email && user.email_verified) : null;
  if (!user) return c.json({ error: 'No verified staff account was found. Complete the account setup first.' }, 400);
  const db = await getDb();
  const [existing] = await db.select().from(platformUsers).where(eq(platformUsers.email, parsed.data.email));
  if (existing && existing.workosUserId !== user.id) return c.json({ error: 'This email is linked to a different identity. No changes were made.' }, 409);

  // One address is one login across the whole platform, and a church admin holds
  // the same address in a different table. Granting platform access used to look
  // only at `platform_users`, so an operator who already ran a church got a second
  // account and a second password. The registry is asked here too: an address that
  // already signs in is adopted, never recreated.
  const { addressHolders } = await import('@/lib/login-identity.server');
  const { groupAddresses } = await import('@/lib/login-identity-directory');
  const entry = groupAddresses(await addressHolders()).get(parsed.data.email);
  const otherIdentities = (entry?.workosUserIds ?? []).filter(id => id !== user.id);
  if (otherIdentities.length > 0) {
    return c.json({ error: 'That address already signs in with a different account. Repair it in Logins first, so one address stays one login.' }, 409);
  }
  const id = existing?.id ?? `plt_${crypto.randomUUID()}`;
  if (existing) await db.update(platformUsers).set({ platformRole: parsed.data.platformRole, status: 'active' }).where(eq(platformUsers.id, id));
  else await db.insert(platformUsers).values({ id, email: parsed.data.email, workosUserId: user.id, fullName: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email, platformRole: parsed.data.platformRole });
  await writeAudit({ actor: `${session.staff.fullName} (${session.staff.id})`, action: existing ? 'update' : 'create', entity: 'platform_staff', entityId: id, summary: `Assigned ${parsed.data.platformRole} access to ${parsed.data.email}` }).catch(() => undefined);
  return c.json({ ok: true });
});
platformAuthApi.onError((_error, c) => c.json({ error: 'Staff sign-in is temporarily unavailable. Please try again.' }, 503));
