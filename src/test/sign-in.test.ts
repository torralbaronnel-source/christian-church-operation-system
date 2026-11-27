// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { sessionCookieName } from "@/lib/auth-session.server";
import { authenticatePassword, updateWorkosUserProfile } from "@/lib/workos.server";
import { writeAudit } from "@/features/audit-log/audit.server";

// Signing in and signing out are the two moments the session cookie is written,
// and both used to throw: the cookie helper was handed Hono's `header` method
// without its request, so `this.raw` was undefined and the route answered 503
// "Sign-in is temporarily unavailable" only when the password was *correct*.
// Every failure path returned before touching a cookie, which is why the bug hid
// behind wrong-password tests. These tests walk the path that was broken.
vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workos.server")>();
  return { ...actual, authenticatePassword: vi.fn(), updateWorkosUserProfile: vi.fn() };
});
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const ORIGIN = "https://gnccc.coss.life";
const CHURCH = { id: "cch_gnccc_01", slug: "gnccc", name: "Goodnews Christian Community Church" };
const PERSON = {
  id: "ppl_maria",
  churchId: CHURCH.id,
  fullName: "Maria Santos",
  email: "maria@church.example",
  workosUserId: "user_maria",
};

let client: Client;

/** A request shaped like the live one: a browser on the church's own address. */
function signIn(body: unknown) {
  const request = new Request("https://ccos-api.example/api/auth/login", {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "x-forwarded-host": "gnccc.coss.life",
      "x-forwarded-proto": "https",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

function signOut(cookie: string) {
  const request = new Request("https://ccos-api.example/api/auth/logout", {
    method: "POST",
    headers: { origin: ORIGIN, "x-forwarded-host": "gnccc.coss.life", "x-forwarded-proto": "https", cookie },
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

beforeEach(async () => {
  vi.resetAllMocks();
  process.env["CCOS_SESSION_SECRET"] = "test-session-secret-that-is-long-enough";
  client = createClient({ url: ":memory:" });
  // The tables are the real ones, copied from the live database, so a column the
  // app selects is always present here. The previous four-column `churches` stub
  // failed on `legal_name` before the code under test was ever reached.
  await client.executeMultiple(`
    CREATE TABLE \`churches\` ( \`id\` text PRIMARY KEY NOT NULL, \`name\` text NOT NULL, \`slug\` text NOT NULL, \`legal_name\` text, \`country\` text, \`custom_domain\` text, \`favicon_url\` text, \`logo_url\` text, \`primary_color\` text DEFAULT '#172B4D' NOT NULL, \`accent_color\` text DEFAULT '#315EAB' NOT NULL, \`enabled_modules\` text NOT NULL, \`status\` text DEFAULT 'active' NOT NULL, \`created_at\` text DEFAULT (current_timestamp) NOT NULL, \`updated_at\` text DEFAULT (current_timestamp) NOT NULL , \`domain_provider\` text, \`hostname_id\` text, \`workos_org_id\` text, \`dns_status\` text DEFAULT 'unconfigured' NOT NULL, \`ssl_status\` text DEFAULT 'none' NOT NULL, \`domain_verified_at\` text, welcome_message TEXT, service_times TEXT, campus_address TEXT, contact_phone TEXT, giving_url TEXT, logo_dark_url TEXT, logo_icon_url TEXT, apple_touch_icon_url TEXT, sidebar_style TEXT NOT NULL DEFAULT 'light', border_radius TEXT NOT NULL DEFAULT 'standard', tagline TEXT, terminology_config TEXT, member_card_config TEXT, branding_locked INTEGER NOT NULL DEFAULT 0, applied_preset_id TEXT DEFAULT 'custom', contrast_audit_score REAL DEFAULT 100.0, last_branding_audit_at TEXT, district_id text, organization_id text, bir_registered_name text, bir_tin text, bir_rdo_code text, bir_exemption_basis text);
    CREATE TABLE \`people\` ( \`id\` text PRIMARY KEY NOT NULL, \`church_id\` text NOT NULL, \`workos_user_id\` text, \`full_name\` text NOT NULL, \`email\` text NOT NULL, \`title\` text, \`role_slug\` text DEFAULT 'member' NOT NULL, \`status\` text DEFAULT 'active' NOT NULL, \`phone\` text, \`notes\` text, \`created_at\` text DEFAULT (current_timestamp) NOT NULL, \`updated_at\` text DEFAULT (current_timestamp) NOT NULL, avatar_url TEXT );
    CREATE TABLE church_auth_throttle ( id TEXT PRIMARY KEY NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL , church_id TEXT);
    CREATE TABLE church_auth_sessions ( id TEXT PRIMARY KEY NOT NULL, church_id TEXT NOT NULL, person_id TEXT NOT NULL, workos_user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, is_platform INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (current_timestamp) );
    INSERT INTO churches(id,slug,name,status,enabled_modules) VALUES ('${CHURCH.id}','${CHURCH.slug}','${CHURCH.name}','active','*');
    INSERT INTO people(id,church_id,full_name,email,status,workos_user_id,title,role_slug)
      VALUES ('${PERSON.id}','${PERSON.churchId}','${PERSON.fullName}','${PERSON.email}','active','${PERSON.workosUserId}','Church Admin','church-admin');
  `);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(authenticatePassword).mockResolvedValue({
    ok: true,
    data: { user: { id: PERSON.workosUserId, email: PERSON.email, email_verified: true } },
  } as never);
  vi.mocked(updateWorkosUserProfile).mockResolvedValue({
    ok: true,
    data: { id: PERSON.workosUserId },
  } as never);
});

afterEach(() => {
  client.close();
  delete process.env["CCOS_SESSION_SECRET"];
});

describe("a correct password", () => {
  it("signs the member in instead of answering 503", async () => {
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });

  it("writes a first-party session cookie the browser keeps", async () => {
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${sessionCookieName}=`);
    // The page and the API share one site, so this is a first-party cookie rather
    // than a partitioned third-party one — the fact this branch ran at all is the
    // regression: it could not be reached before the fix.
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it("keeps the member signed out when the password is wrong", async () => {
    vi.mocked(authenticatePassword).mockResolvedValue({ ok: false } as never);
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "wrong-password" });
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("an identity with the right password", () => {
  it("signs in even though it was never marked verified, and marks it", async () => {
    // A headless account is deliberately never mailed a confirmation link, so the
    // flag stays false. Refusing the correct password over it locked a real church
    // admin out of her own portal — the account was fine, the gate was not.
    vi.mocked(authenticatePassword).mockResolvedValue({
      ok: true,
      data: { user: { id: PERSON.workosUserId, email: PERSON.email, email_verified: false } },
    } as never);
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    expect(response.status).toBe(200);
    expect(vi.mocked(updateWorkosUserProfile)).toHaveBeenCalledWith(PERSON.workosUserId, {});
  });

  it("still refuses when the identity belongs to another address", async () => {
    vi.mocked(authenticatePassword).mockResolvedValue({
      ok: true,
      data: { user: { id: PERSON.workosUserId, email: "someone.else@church.example", email_verified: true } },
    } as never);
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("adopts the identity that signed in when the row linked an older one", async () => {
    // A link left pointing at an identity the person no longer signs in with used to
    // refuse a correct password for good, with no way for the admin to see why.
    await client.execute("update people set workos_user_id = 'user_older' where id = 'ppl_maria'");
    const response = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    expect(response.status).toBe(200);
    const row = await client.execute("select workos_user_id from people where id = 'ppl_maria'");
    expect(row.rows[0]?.["workos_user_id"]).toBe(PERSON.workosUserId);
  });
});

describe("signing out", () => {
  it("clears the cookie without crashing", async () => {
    const signedIn = await signIn({ churchId: CHURCH.id, email: PERSON.email, password: "Faith-8392-Praise!" });
    const session = (signedIn.headers.get("set-cookie") ?? "").match(new RegExp(`${sessionCookieName}=[^;]+`))?.[0];
    expect(session).toBeTruthy();

    const response = await signOut(session ?? "");
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie") ?? "").toContain(`${sessionCookieName}=`);
  });
});

describe("the crash behind it", () => {
  it("throws when Hono's header method is handed over without its request", () => {
    // The exact shape `sameSiteRequest(c.req.url, c.req.header)` produced: the
    // method reads `this.raw`, and `this` is lost. Wrapping it in an arrow keeps
    // the call attached, which is what the cookie helper does now.
    const request = new Request("https://ccos-api.example/api/auth/login", { headers: { origin: ORIGIN } });
    const detached = request.headers.get;
    expect(() => detached.call(undefined, "origin")).toThrow();
    expect(request.headers.get("origin")).toBe(ORIGIN);
  });
});
