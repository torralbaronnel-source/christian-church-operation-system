// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from '@/lib/schema';
import { writeAudit } from '@/features/audit-log/audit.server';
import { getDb } from '@/lib/db.server';
import { authenticatePassword, findWorkosStaff } from '@/lib/workos.server';
import { platformAuthApi } from '@/api/platform-auth.server';
import { canPlatform, staffLoginSchema } from '@/lib/platform-access';
import { getDevSession, hasDevSession, requireDevAccess } from '@/lib/dev-access.server';
import { getCookie, getRequest } from '@tanstack/react-start/server';
vi.mock('@/lib/db.server', () => ({ getDb: vi.fn() }));
vi.mock('@/lib/workos.server', () => ({ authenticatePassword: vi.fn(), findWorkosStaff: vi.fn() }));
vi.mock('@/features/audit-log/audit.server', () => ({ writeAudit: vi.fn() }));
vi.mock('@tanstack/react-start/server', () => ({ getCookie: vi.fn(), getRequest: vi.fn() }));
let client: Client;
const email = 'staff@example.test';
const identity = { id: 'user_staff', email, email_verified: true };
beforeEach(async () => {
  vi.resetAllMocks(); vi.stubEnv('CCOS_SESSION_SECRET', 'test-signing-secret-at-least-thirty-two-characters');
  client = createClient({ url: ':memory:' });
  await client.executeMultiple(`CREATE TABLE platform_users (id TEXT PRIMARY KEY, workos_user_id TEXT NOT NULL, email TEXT NOT NULL, full_name TEXT NOT NULL, platform_role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE platform_auth_sessions (id TEXT PRIMARY KEY, staff_id TEXT NOT NULL, workos_user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE church_auth_throttle (id TEXT PRIMARY KEY, church_id TEXT, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE churches (id TEXT PRIMARY KEY, slug TEXT, name TEXT, status TEXT, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT);
    CREATE TABLE church_admins (id TEXT PRIMARY KEY, church_id TEXT, email TEXT, full_name TEXT, title TEXT, phone TEXT, role_slug TEXT, status TEXT, workos_user_id TEXT, workos_invitation_id TEXT, avatar_url TEXT);
    CREATE TABLE people (id TEXT PRIMARY KEY, church_id TEXT, email TEXT, full_name TEXT, title TEXT, phone TEXT, role_slug TEXT, status TEXT, workos_user_id TEXT, avatar_url TEXT);
    CREATE TABLE login_identities (id TEXT PRIMARY KEY, email TEXT NOT NULL, workos_user_id TEXT, status TEXT, first_church_id TEXT, last_church_id TEXT, link_count INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO platform_users(id,workos_user_id,email,full_name,platform_role,status) VALUES ('staff','user_staff','staff@example.test','Test Staff','owner','active');`);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }));
  vi.mocked(writeAudit).mockResolvedValue(undefined);
  vi.mocked(authenticatePassword).mockResolvedValue({ ok: true, data: { user: identity } });
});
afterEach(() => { client.close(); vi.unstubAllEnvs(); });
async function login() {
  return platformAuthApi.request('http://localhost/login', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'test-password' }) });
}
async function token() {
  const response = await login(); expect(response.status).toBe(200);
  const cookie = response.headers.get('set-cookie');
  const value = cookie?.match(/ccos_dev_session=([^;]+)/)?.[1];
  if (!value) throw new Error('Expected signed cookie');
  return value;
}
describe('platform staff permission policy', () => {
  it('gives Owner all console permissions', () => { for (const action of ['read', 'write', 'delete', 'manage-staff'] as const) expect(canPlatform('owner', action)).toBe(true); });
  it('allows Admin to provision and update but not delete or promote staff', () => { expect(canPlatform('admin', 'write')).toBe(true); expect(canPlatform('admin', 'delete')).toBe(false); expect(canPlatform('admin', 'manage-staff')).toBe(false); });
  it('keeps Moderator read-only', () => { expect(canPlatform('moderator', 'read')).toBe(true); expect(canPlatform('moderator', 'write')).toBe(false); expect(canPlatform('moderator', 'delete')).toBe(false); });
  it('denies unknown roles', () => { expect(canPlatform('church-admin', 'read')).toBe(false); });
  it('does not require a church on platform login', () => { expect(staffLoginSchema.safeParse({ email, password: 'secret' }).success).toBe(true); });
});
describe('verified, revocable platform sessions', () => {
  it('lets an Owner assign an existing verified WorkOS staff account and persists its role', async () => {
    const value = await token();
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [{ id: 'user_admin', email: 'admin@example.test', email_verified: true, first_name: 'Test', last_name: 'Admin' }] } });
    const response = await platformAuthApi.request('http://localhost/staff', { method: 'POST', headers: { origin: 'http://localhost', cookie: `ccos_dev_session=${value}`, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.test', platformRole: 'admin' }) });
    expect(response.status).toBe(200);
    const list = await platformAuthApi.request('/staff', { headers: { cookie: `ccos_dev_session=${value}` } });
    expect(await list.json()).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'admin@example.test', platformRole: 'admin', fullName: 'Test Admin' })]));
  });
  it('prevents Admin from promoting platform staff through the API', async () => {
    const value = await token(); await client.execute("UPDATE platform_users SET platform_role='admin'");
    const response = await platformAuthApi.request('http://localhost/staff', { method: 'POST', headers: { origin: 'http://localhost', cookie: `ccos_dev_session=${value}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, platformRole: 'owner' }) });
    expect(response.status).toBe(403); expect(findWorkosStaff).not.toHaveBeenCalled();
  });
  it('signs in through WorkOS with no church row and reads identity back', async () => {
    const value = await token(); expect(authenticatePassword).toHaveBeenCalledWith(email, 'test-password');
    const response = await platformAuthApi.request('/me', { headers: { cookie: `ccos_dev_session=${value}` } });
    expect(await response.json()).toMatchObject({ authenticated: true, staff: { id: 'staff', platformRole: 'owner' } });
  });
  it('rejects a WorkOS identity not matching the staff assignment', async () => { vi.mocked(authenticatePassword).mockResolvedValue({ ok: true, data: { user: { ...identity, id: 'other_identity' } } }); expect((await login()).status).toBe(401); });
  it('rejects unverified email', async () => { vi.mocked(authenticatePassword).mockResolvedValue({ ok: true, data: { user: { ...identity, email_verified: false } } }); expect((await login()).status).toBe(401); });
  it('rejects suspended staff on every request', async () => { const value = await token(); await client.execute("UPDATE platform_users SET status='suspended'"); expect(await getDevSession(value)).toBeNull(); });
  it('revalidates role changes and prevents Admin receiving the legacy owner bypass', async () => { const value = await token(); await client.execute("UPDATE platform_users SET platform_role='admin'"); expect((await getDevSession(value))?.staff.platformRole).toBe('admin'); expect(await hasDevSession(value)).toBe(false); });
  it('enforces Moderator write denial at the server function guard', async () => { const value = await token(); await client.execute("UPDATE platform_users SET platform_role='moderator'"); vi.mocked(getCookie).mockReturnValue(value); vi.mocked(getRequest).mockReturnValue(new Request('http://localhost/operation', { method: 'POST', headers: { origin: 'http://localhost' } })); await expect(requireDevAccess('write')).rejects.toThrow('does not permit'); await expect(requireDevAccess('read')).resolves.toMatchObject({ platformRole: 'moderator' }); });
  it('refuses Admin deletion and staff management at the server guard', async () => { const value = await token(); await client.execute("UPDATE platform_users SET platform_role='admin'"); vi.mocked(getCookie).mockReturnValue(value); vi.mocked(getRequest).mockReturnValue(new Request('http://localhost/operation', { method: 'POST', headers: { origin: 'http://localhost' } })); await expect(requireDevAccess('delete')).rejects.toThrow('does not permit'); await expect(requireDevAccess('manage-staff')).rejects.toThrow('does not permit'); });
  it('revokes the session at sign-out, so replay fails', async () => { const value = await token(); const response = await platformAuthApi.request('http://localhost/logout', { method: 'POST', headers: { origin: 'http://localhost', cookie: `ccos_dev_session=${value}` } }); expect(response.status).toBe(200); expect(await getDevSession(value)).toBeNull(); });
  it('rejects forged and expired tokens', async () => { const value = await token(); expect(await getDevSession(`${value}forged`)).toBeNull(); await client.execute('UPDATE platform_auth_sessions SET expires_at=0'); expect(await getDevSession(value)).toBeNull(); });
  it('refuses login requests from another origin', async () => { const response = await platformAuthApi.request('http://localhost/login', { method: 'POST', headers: { origin: 'https://attacker.test' } }); expect(response.status).toBe(403); expect(authenticatePassword).not.toHaveBeenCalled(); });
  it('does not authenticate a former developer key as a session', async () => { expect(await hasDevSession('old-developer-password')).toBe(false); });
});
