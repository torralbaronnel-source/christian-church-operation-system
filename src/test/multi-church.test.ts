// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { sessionCookieName } from "@/lib/auth-session.server";
import { authenticatePassword } from "@/lib/workos.server";
import { writeAudit } from "@/features/audit-log/audit.server";

// One person, two churches.
//
// The invariant under test is that identity is global and authority is not: the
// same password opens both churches, and entering either one is decided by that
// church's own roll. A session belongs to exactly one church and to one host, so
// the hop between them is a short-lived pass claimed on the target's address —
// never a session minted for one church while standing in another.
vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workos.server")>();
  return { ...actual, authenticatePassword: vi.fn(), updateWorkosUserProfile: vi.fn() };
});
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const CHURCH_A = { id: "cch_yesteam_03", slug: "yesteam", name: "YesTeam Manila" };
const CHURCH_B = { id: "cch_grace_02", slug: "grace", name: "Grace Fellowship Antipolo" };
const EMAIL = "pastor.john@example.com";
const WORKOS_ID = "user_john";
const PERSON_A = "ppl_yesteam_john";
const PERSON_B = "ppl_grace_john";

let client: Client;

type Body = Record<string, unknown>;

/** A call shaped like the live one: the browser's origin plus the church host it is on. */
function call(path: string, options: { host?: string; cookie?: string; body?: Body } = {}) {
  const host = options.host ?? "yesteam.coss.life";
  const headers: Record<string, string> = {
    origin: `https://${host}`,
    "x-forwarded-host": host,
    "x-forwarded-proto": "https",
    "content-type": "application/json",
  };
  if (options.cookie) headers["cookie"] = options.cookie;
  const init: RequestInit = { method: options.body === undefined ? "GET" : "POST", headers };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  const request = new Request(`https://ccos-api.example${path}`, init);
  return runWithRequest(request, () => apiApp.fetch(request));
}

function sessionCookie(response: Response): string {
  return (response.headers.get("set-cookie") ?? "").match(new RegExp(`${sessionCookieName}=[^;]+`))?.[0] ?? "";
}

/** The pass carried in a switch landing address, ready to redeem. */
function passFrom(redirectUrl: string): string {
  const code = /#switch=(.+)$/.exec(redirectUrl)?.[1] ?? "";
  return decodeURIComponent(code);
}

beforeEach(async () => {
  vi.resetAllMocks();
  process.env["CCOS_SESSION_SECRET"] = "test-session-secret-that-is-long-enough";
  client = createClient({ url: ":memory:" });
  await client.executeMultiple(`
    CREATE TABLE \`churches\` ( \`id\` text PRIMARY KEY NOT NULL, \`name\` text NOT NULL, \`slug\` text NOT NULL, \`legal_name\` text, \`country\` text, \`custom_domain\` text, \`favicon_url\` text, \`logo_url\` text, \`primary_color\` text DEFAULT '#172B4D' NOT NULL, \`accent_color\` text DEFAULT '#315EAB' NOT NULL, \`enabled_modules\` text NOT NULL, \`status\` text DEFAULT 'active' NOT NULL, \`created_at\` text DEFAULT (current_timestamp) NOT NULL, \`updated_at\` text DEFAULT (current_timestamp) NOT NULL , \`domain_provider\` text, \`hostname_id\` text, \`workos_org_id\` text, \`dns_status\` text DEFAULT 'unconfigured' NOT NULL, \`ssl_status\` text DEFAULT 'none' NOT NULL, \`domain_verified_at\` text, welcome_message TEXT, service_times TEXT, campus_address TEXT, contact_phone TEXT, giving_url TEXT, logo_dark_url TEXT, logo_icon_url TEXT, apple_touch_icon_url TEXT, sidebar_style TEXT NOT NULL DEFAULT 'light', border_radius TEXT NOT NULL DEFAULT 'standard', tagline TEXT, terminology_config TEXT, member_card_config TEXT, branding_locked INTEGER NOT NULL DEFAULT 0, applied_preset_id TEXT DEFAULT 'custom', contrast_audit_score REAL DEFAULT 100.0, last_branding_audit_at TEXT, district_id text, organization_id text, bir_registered_name text, bir_tin text, bir_rdo_code text, bir_exemption_basis text);
    CREATE TABLE \`people\` ( \`id\` text PRIMARY KEY NOT NULL, \`church_id\` text NOT NULL, \`workos_user_id\` text, \`full_name\` text NOT NULL, \`email\` text NOT NULL, \`title\` text, \`role_slug\` text DEFAULT 'member' NOT NULL, \`status\` text DEFAULT 'active' NOT NULL, \`phone\` text, \`notes\` text, \`created_at\` text DEFAULT (current_timestamp) NOT NULL, \`updated_at\` text DEFAULT (current_timestamp) NOT NULL, avatar_url TEXT );
    CREATE TABLE church_auth_throttle ( id TEXT PRIMARY KEY NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL , church_id TEXT);
    CREATE TABLE church_auth_sessions ( id TEXT PRIMARY KEY NOT NULL, church_id TEXT NOT NULL, person_id TEXT NOT NULL, workos_user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, is_platform INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (current_timestamp) );
    CREATE TABLE \`platform_users\` ( \`id\` text PRIMARY KEY NOT NULL, \`workos_user_id\` text, \`email\` text NOT NULL, \`full_name\` text NOT NULL, \`platform_role\` text NOT NULL, \`status\` text DEFAULT 'active' NOT NULL, \`created_at\` text DEFAULT (current_timestamp) NOT NULL, \`updated_at\` text DEFAULT (current_timestamp) NOT NULL );
    CREATE TABLE church_relationships ( id TEXT PRIMARY KEY NOT NULL, parent_church_id TEXT NOT NULL, child_church_id TEXT NOT NULL, relationship_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_by TEXT, ended_at TEXT, created_at TEXT NOT NULL DEFAULT (current_timestamp), updated_at TEXT NOT NULL DEFAULT (current_timestamp) );
    INSERT INTO churches(id,slug,name,status,enabled_modules) VALUES ('${CHURCH_A.id}','${CHURCH_A.slug}','${CHURCH_A.name}','active','*');
    INSERT INTO churches(id,slug,name,status,enabled_modules) VALUES ('${CHURCH_B.id}','${CHURCH_B.slug}','${CHURCH_B.name}','active','*');
    INSERT INTO people(id,church_id,full_name,email,status,workos_user_id,title,role_slug)
      VALUES ('${PERSON_A}','${CHURCH_A.id}','John Pastor','${EMAIL}','active','${WORKOS_ID}','Senior Pastor','church-admin');
    INSERT INTO people(id,church_id,full_name,email,status,workos_user_id,title,role_slug)
      VALUES ('${PERSON_B}','${CHURCH_B.id}','John Pastor','${EMAIL}','active','${WORKOS_ID}','Guest Preacher','member');
  `);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(authenticatePassword).mockResolvedValue({
    ok: true,
    data: { user: { id: WORKOS_ID, email: EMAIL, email_verified: true } },
  } as never);
});

afterEach(() => {
  client.close();
  delete process.env["CCOS_SESSION_SECRET"];
});

describe("signing in without naming a church", () => {
  it("answers which churches the login belongs to instead of signing in", async () => {
    const response = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; ticket: string; churches: { churchId: string; roleTitle: string }[] };
    expect(body.status).toBe("requires_selection");
    expect(body.ticket).toBeTruthy();
    expect(body.churches.map((row) => row.churchId).sort()).toEqual([CHURCH_A.id, CHURCH_B.id].sort());
    // The role shown is the one that church gave, not one shared title.
    expect(body.churches.find((row) => row.churchId === CHURCH_A.id)?.roleTitle).toBe("Senior Pastor");
    expect(body.churches.find((row) => row.churchId === CHURCH_B.id)?.roleTitle).toBe("Guest Preacher");
    // A picker must not arrive already signed in: a session names one church.
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("signs straight in when the login belongs to only one church", async () => {
    await client.execute(`delete from people where id = '${PERSON_B}'`);
    const response = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok?: boolean; token?: string; status?: string };
    expect(body.ok).toBe(true);
    expect(body.token).toBeTruthy();
    expect(sessionCookie(response)).toContain(`${sessionCookieName}=`);
  });

  it("refuses an identity with no church at all, without saying which part failed", async () => {
    await client.execute("delete from people");
    const response = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("still refuses a wrong password before it lists anything", async () => {
    vi.mocked(authenticatePassword).mockResolvedValue({ ok: false } as never);
    const response = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "wrong-password" } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("locks a universal login after five wrong passwords", async () => {
    // The throttle is keyed by the church and the email; a universal login names no
    // church, so the key is the email alone and the platform-wide IP counter still
    // watches. Dropping the church from the form must not drop the lockout too.
    vi.mocked(authenticatePassword).mockResolvedValue({ ok: false } as never);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "wrong-password" } });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 5).every((status) => status === 401)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("pins the church named by the address instead of offering a picker", async () => {
    // On a church's own address there is nothing to choose: the address already
    // answered it, and a picker there would offer a tenant this host does not serve.
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok?: boolean; token?: string; status?: string };
    expect(body.status).toBeUndefined();
    expect(body.ok).toBe(true);
    const rows = await client.execute("select church_id from church_auth_sessions");
    expect(rows.rows[0]?.["church_id"]).toBe(CHURCH_A.id);
  });
});

describe("choosing a church from the picker", () => {
  it("hands back a pass for that church's own address, not a session here", async () => {
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const response = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; redirectUrl: string };
    expect(body.status).toBe("authenticated");
    expect(body.redirectUrl).toContain(CHURCH_B.slug);
    expect(body.redirectUrl).toContain("/login#switch=");
    // The pass never sits in a query string: only the fragment carries it.
    expect(body.redirectUrl).not.toContain("?switch=");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a church the person holds no seat in", async () => {
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    // The seat is removed between signing in and choosing: the ticket proves the
    // identity, never the membership, so the roll decides and the answer is no.
    await client.execute(`delete from people where id = '${PERSON_B}'`);
    const response = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("refuses a made-up ticket", async () => {
    const response = await call("/api/auth/select-church", { body: { ticket: "not-a-real-ticket", churchId: CHURCH_A.id } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "That sign-in expired. Enter your email and password again." });
  });
});

describe("the hop between churches", () => {
  it("claims the pass on the target church's address and writes its session there", async () => {
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const chosen = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    const { redirectUrl } = (await chosen.json()) as { redirectUrl: string };

    const response = await call("/api/auth/switch-redeem", { host: "grace.coss.life", body: { code: passFrom(redirectUrl) } });
    expect(response.status).toBe(200);
    expect(sessionCookie(response)).toContain(`${sessionCookieName}=`);
    const row = await client.execute("select church_id, person_id from church_auth_sessions");
    expect(row.rows[0]?.["church_id"]).toBe(CHURCH_B.id);
    expect(row.rows[0]?.["person_id"]).toBe(PERSON_B);
  });

  it("refuses a pass presented on a different church's address", async () => {
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const chosen = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    const { redirectUrl } = (await chosen.json()) as { redirectUrl: string };

    const response = await call("/api/auth/switch-redeem", { host: "yesteam.coss.life", body: { code: passFrom(redirectUrl) } });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "That pass belongs to another church." });
  });

  it("will not accept a sign-in ticket in place of a switch pass", async () => {
    // The two tokens are signed with the same key, so only the audience keeps them
    // apart. A selection ticket must not open a church's portal on its own.
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const response = await call("/api/auth/switch-redeem", { host: "grace.coss.life", body: { code: ticket } });
    expect(response.status).toBe(401);
    expect(sessionCookie(response)).toBe("");
  });

  it("refuses a suspended person's pass", async () => {
    const started = await call("/api/auth/login", { host: "coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const chosen = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    const { redirectUrl } = (await chosen.json()) as { redirectUrl: string };
    await client.execute(`update people set status = 'suspended' where id = '${PERSON_B}'`);
    const response = await call("/api/auth/switch-redeem", { host: "grace.coss.life", body: { code: passFrom(redirectUrl) } });
    expect(response.status).toBe(401);
  });
});

describe("the in-portal switcher", () => {
  async function signedIntoA() {
    const response = await call("/api/auth/login", { body: { churchId: CHURCH_A.id, email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    return sessionCookie(response);
  }

  it("lists both churches and marks the one being shown", async () => {
    const cookie = await signedIntoA();
    const response = await call("/api/auth/my-churches", { cookie });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { activeChurchId: string; memberships: { churchId: string; isActive: boolean }[] };
    expect(body.activeChurchId).toBe(CHURCH_A.id);
    expect(body.memberships).toHaveLength(2);
    expect(body.memberships.find((row) => row.churchId === CHURCH_A.id)?.isActive).toBe(true);
    expect(body.memberships.find((row) => row.churchId === CHURCH_B.id)?.isActive).toBe(false);
  });

  it("carries the facts the menu needs: the mother flag and when each was opened", async () => {
    // The switcher and the Hub read one builder on the server, so the menu can badge
    // the mother church and point at the one last opened instead of keeping a second,
    // drifting copy of the same question.
    const cookie = await signedIntoA();
    const response = await call("/api/auth/my-churches", { cookie });
    const body = (await response.json()) as { memberships: { churchId: string; isMother: boolean; lastOpenedAt: string | null }[] };
    expect(body.memberships.every((row) => typeof row.isMother === "boolean")).toBe(true);
    expect(body.memberships.every((row) => row.lastOpenedAt === null || typeof row.lastOpenedAt === "string")).toBe(true);
    // Signing in here made this the church last opened, which is what Continue says.
    expect(body.memberships.find((row) => row.churchId === CHURCH_A.id)?.lastOpenedAt).toBeTruthy();
  });

  it("answers a pass for the other church rather than a session for it", async () => {
    const cookie = await signedIntoA();
    const response = await call("/api/auth/switch-church", { cookie, body: { targetChurchId: CHURCH_B.id } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; targetUrl: string };
    expect(body.ok).toBe(true);
    expect(body.targetUrl).toContain(CHURCH_B.slug);
    expect(body.targetUrl).toContain("/login#switch=");
    // Nothing was written for church B on this host.
    const rows = await client.execute("select church_id from church_auth_sessions");
    expect(rows.rows.every((row) => row["church_id"] === CHURCH_A.id)).toBe(true);
  });

  it("refuses a church the person holds no seat in", async () => {
    const cookie = await signedIntoA();
    await client.execute(`delete from people where id = '${PERSON_B}'`);
    const response = await call("/api/auth/switch-church", { cookie, body: { targetChurchId: CHURCH_B.id } });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "You do not hold a seat in that church." });
  });

  it("refuses anyone who is not signed in", async () => {
    const list = await call("/api/auth/my-churches");
    expect(list.status).toBe(401);
    const switchIt = await call("/api/auth/switch-church", { body: { targetChurchId: CHURCH_B.id } });
    expect(switchIt.status).toBe(401);
  });
});

describe("signing in at the wrong church's door", () => {
  // Phase 4 of `docs/church-hub.md`. A correct password typed on a sister church's
  // address used to be answered with the sentence reserved for a wrong password,
  // and the Church Hub — the one screen that could have helped — could not be
  // reached from there at all. The password is proved before any of this runs, so
  // the answer is now the seats it opens.
  //
  // The refusal must not soften: no seat anywhere keeps the identical sentence and
  // status, because a door that answers differently for a real address and a
  // made-up one tells strangers which addresses are real.

  it("answers with the seat the login really holds instead of calling the password invalid", async () => {
    // His only seat is at Grace; he is standing on Yes Team's address.
    await client.execute(`delete from people where id = '${PERSON_A}'`);
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status?: string; ticket?: string; churches?: { churchId: string }[] };
    expect(body.status).toBe("requires_selection");
    expect(body.ticket).toBeTruthy();
    expect(body.churches?.map((row) => row.churchId)).toEqual([CHURCH_B.id]);
    // Still no session here: a cookie belongs to one church and to one host, and
    // this host is not the church that holds him.
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("carries every seat to the Hub when the address belongs to none of them", async () => {
    await client.execute("INSERT INTO churches (id, slug, name, status, enabled_modules) VALUES ('cch_third_09','third','Third Church','active','*')");
    const response = await call("/api/auth/login", { host: "third.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status?: string; churches?: { churchId: string }[] };
    expect(body.status).toBe("requires_selection");
    expect(body.churches?.map((row) => row.churchId).sort()).toEqual([CHURCH_A.id, CHURCH_B.id].sort());
  });

  it("keeps the identical refusal for a login with no seat anywhere", async () => {
    await client.execute("delete from people");
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("never offers a suspended seat", async () => {
    // His own seat is suspended and he holds nothing elsewhere, so the wrong door
    // says exactly what it said before: nothing.
    await client.execute(`update people set status = 'suspended' where id = '${PERSON_A}'`);
    await client.execute(`delete from people where id = '${PERSON_B}'`);
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("still refuses a wrong password at the wrong door", async () => {
    vi.mocked(authenticatePassword).mockResolvedValue({ ok: false } as never);
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "wrong-password" } });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Invalid email, password, or church access." });
  });

  it("finishes the journey on the church's own address", async () => {
    // The fix must not merely move the wall: the seat it offers has to be a seat he
    // can actually open, with the session written on that church's own host.
    await client.execute(`delete from people where id = '${PERSON_A}'`);
    const started = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const chosen = await call("/api/auth/select-church", { body: { ticket, churchId: CHURCH_B.id } });
    const { redirectUrl } = (await chosen.json()) as { redirectUrl: string };
    expect(redirectUrl).toContain(CHURCH_B.slug);
    const response = await call("/api/auth/switch-redeem", { host: "grace.coss.life", body: { code: passFrom(redirectUrl) } });
    expect(response.status).toBe(200);
    const row = await client.execute("select church_id, person_id from church_auth_sessions");
    expect(row.rows[0]?.["church_id"]).toBe(CHURCH_B.id);
    expect(row.rows[0]?.["person_id"]).toBe(PERSON_B);
  });

  it("hands the Hub the same seats from the ticket that door issued", async () => {
    // The two halves have to agree: the ticket handed back at the wrong door is the
    // same one the Hub spends, and the mother badge still comes from the stored
    // link rather than from anything this flow passes along. He holds both seats,
    // and Grace is recorded as Yes Team's mother, so Grace is badged and listed
    // first — the badge marks a church that is somebody's mother here, not one that
    // merely has a mother.
    await client.execute("INSERT INTO churches (id, slug, name, status, enabled_modules) VALUES ('cch_third_09','third','Third Church','active','*')");
    await client.execute(`INSERT INTO church_relationships (id, parent_church_id, child_church_id, relationship_type, status) VALUES ('rel_1','${CHURCH_B.id}','${CHURCH_A.id}','mother-daughter','active')`);
    const started = await call("/api/auth/login", { host: "third.coss.life", body: { email: EMAIL, password: "Faith-8392-Praise!" } });
    const { ticket } = (await started.json()) as { ticket: string };
    const response = await call("/api/auth/hub-seats", { body: { ticket } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { churches: { churchId: string; isMother: boolean }[] };
    expect(body.churches.map((seat) => seat.churchId)).toEqual([CHURCH_B.id, CHURCH_A.id]);
    expect(body.churches[0]?.isMother).toBe(true);
    expect(body.churches[1]?.isMother).toBe(false);
  });

  it("still lets a platform owner through any church address", async () => {
    // The owner's authority is above every tenant, so she is deliberately exempt
    // from a church's own door and must never be caught by the wrong-door path.
    await client.execute("INSERT INTO platform_users (id, workos_user_id, email, full_name, platform_role, status) VALUES ('pu_owner','user_owner','owner@coss.life','Platform Owner','owner','active')");
    vi.mocked(authenticatePassword).mockResolvedValue({ ok: true, data: { user: { id: "user_owner", email: "owner@coss.life", email_verified: true } } } as never);
    const response = await call("/api/auth/login", { host: "yesteam.coss.life", body: { email: "owner@coss.life", password: "Owner-8392-Praise!" } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok?: boolean; status?: string };
    expect(body.ok).toBe(true);
    expect(body.status).toBeUndefined();
  });
});
