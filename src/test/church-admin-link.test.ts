// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { createHeadlessWorkosUser, findWorkosStaff } from "@/lib/workos.server";
import { sendPortalWelcomeEmail } from "@/lib/credential-email.server";
import { inviteChurchAdmin, updateTenantAdmin } from "@/lib/churches.server";

// One address is one login, and the password is the access.
//
// WorkOS no longer invites anybody: it keys a person by email, so a second
// invitation for an address that already signs in minted a second account and left
// the church that person already ran unreachable on their own password. The rules
// these tests pin down:
//
//   a known address  → adopt the identity it already has, mail nothing, its
//                      existing password opens the new church immediately;
//   a new address    → create ONE headless login with a generated password and
//                      mail the portal link, the address and that password;
//   a changed email  → refused when the new address already belongs to another
//                      identity, because that is the state the Logins repair
//                      screen exists to undo.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  updateWorkosUserProfile: vi.fn(),
  createWorkosOrganization: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/lib/credential-email.server", () => ({ sendPortalWelcomeEmail: vi.fn() }));
vi.mock("@/lib/tenant-provisioning.server", () => ({
  sendChurchWelcomeEmail: vi.fn(async () => ({ ok: true, id: "mail_welcome" })),
  seedTenantFinance: vi.fn(),
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));
vi.mock("@/features/permissions/default-roles.server", () => ({ provisionDefaultRoles: vi.fn() }));

const EMAIL = "pastor.john@example.test";
const WORKOS_ID = "user_john_existing";
const NEW_ID = "user_john_created";
const CHURCH = { id: "cch_grace_02", slug: "grace", name: "Grace Fellowship" };

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_admins", schema.churchAdmins],
  ["people", schema.people],
  ["church_members", schema.churchMembers],
  ["audit_logs", schema.auditLogs],
  ["login_identities", schema.loginIdentities],
  // The address sweep reads platform staff too: an operator who also runs a church
  // is one address, not two accounts.
  ["platform_users", schema.platformUsers],
];

let client: Client;

/** The empty table the shipped schema describes, every column nullable. */
async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{
    name: string;
    dataType: string;
  }>;
  const definitions = columns.map((column) => {
    const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function rows(sql: string): Promise<Array<Record<string, unknown>>> {
  const result = await client.execute(sql);
  return result.rows as unknown as Array<Record<string, unknown>>;
}

/** A church with no admin yet, exactly as the creation form leaves it. */
async function seed() {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)",
    args: [CHURCH.id, CHURCH.slug, CHURCH.name, "active"],
  });
}

const ADMIN_INPUT = { fullName: "John Pastor", email: EMAIL, title: "Senior Pastor" };

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  // A church with no stored organization gets one created first; without an
  // answer the provisioning stops before it ever reaches the identity lookup.
  const { createWorkosOrganization } = await import("@/lib/workos.server");
  vi.mocked(createWorkosOrganization).mockResolvedValue({
    ok: true,
    data: { id: "org_grace_01" },
  } as never);
  await seed();
  // A saved admin also refreshes the profile on their shared login, so the mock has
  // to answer — an empty mock would fail the whole save, not just that step.
  const { updateWorkosUserProfile } = await import("@/lib/workos.server");
  vi.mocked(updateWorkosUserProfile).mockResolvedValue({ ok: true, data: { id: "user_any" } } as never);
});

afterEach(() => {
  client.close();
});

describe("adding an admin whose address already signs in", () => {
  beforeEach(() => {
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: WORKOS_ID, email: EMAIL, email_verified: true }] },
    } as never);
  });

  it("records the address once in the login registry", async () => {
    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    expect(result.ok).toBe(true);
    // One row for the address is what makes "one password, many churches" true.
    // Invitations are retired, so this is the only place the link is written down.
    const logins = await rows("SELECT email, workos_user_id FROM login_identities");
    expect(logins).toHaveLength(1);
    expect(logins[0]?.["email"]).toBe(EMAIL);
    expect(logins[0]?.["workos_user_id"]).toBe(WORKOS_ID);
  });

  it("links from the registry alone, without needing the WorkOS lookup", async () => {
    // The address already has platform access: the registry knows the identity, so
    // the new church is joined to it even when WorkOS cannot be reached. No second
    // account, no password change, no invitation.
    await client.execute({
      sql: "INSERT INTO login_identities (id, email, workos_user_id, status) VALUES (?, ?, ?, ?)",
      args: [EMAIL, EMAIL, WORKOS_ID, "active"],
    });
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: false, error: "WorkOS is down." } as never);

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    if (!result.ok) throw new Error(result.error);

    expect(createHeadlessWorkosUser).not.toHaveBeenCalled();
    expect(sendPortalWelcomeEmail).not.toHaveBeenCalled();
    const admins = await rows("SELECT workos_user_id, status FROM church_admins");
    expect(admins[0]?.["workos_user_id"]).toBe(WORKOS_ID);
    expect(admins[0]?.["status"]).toBe("active");
  });

  it("adopts the existing identity instead of creating a second one", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    expect(createHeadlessWorkosUser).not.toHaveBeenCalled();
  });

  it("saves the admin row as active, pointing at the login they already use", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    const admins = await rows("SELECT workos_user_id, status, workos_invitation_id FROM church_admins");
    expect(admins[0]?.["workos_user_id"]).toBe(WORKOS_ID);
    expect(admins[0]?.["status"]).toBe("active");
    expect(admins[0]?.["workos_invitation_id"]).toBeNull();
  });

  it("carries that identity onto the new church's own roll", async () => {
    // Without the link on the people row the picker cannot find this church, so
    // the same password would open only the first one.
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    const people = await rows("SELECT workos_user_id, role_slug, status FROM people");
    expect(people[0]?.["workos_user_id"]).toBe(WORKOS_ID);
    expect(people[0]?.["role_slug"]).toBe("church-admin");
    expect(people[0]?.["status"]).toBe("active");
  });

  it("mails nothing, because no password was set for them", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    expect(sendPortalWelcomeEmail).not.toHaveBeenCalled();
  });

  it("says on its own line that the login was linked", async () => {
    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    if (!result.ok) throw new Error(result.error);
    expect(result.steps ?? []).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "ok" }),
    );
  });
});

describe("adding an admin WorkOS has never seen", () => {
  beforeEach(() => {
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [] } } as never);
    vi.mocked(createHeadlessWorkosUser).mockResolvedValue({
      ok: true,
      data: { id: NEW_ID, email: EMAIL },
    } as never);
    vi.mocked(sendPortalWelcomeEmail).mockResolvedValue({ ok: true } as never);
  });

  it("creates exactly one login with a password, and mails it instead of inviting", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    expect(createHeadlessWorkosUser).toHaveBeenCalledTimes(1);
    expect(sendPortalWelcomeEmail).toHaveBeenCalledTimes(1);
    const created = vi.mocked(createHeadlessWorkosUser).mock.calls[0]?.[0];
    expect(created?.email).toBe(EMAIL);
    expect((created?.password ?? "").length).toBeGreaterThanOrEqual(8);
  });

  it("mails the portal link, the address and that same password", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    const mail = vi.mocked(sendPortalWelcomeEmail).mock.calls[0]?.[0];
    const password = vi.mocked(createHeadlessWorkosUser).mock.calls[0]?.[0]?.password;
    expect(mail?.to).toBe(EMAIL);
    expect(mail?.password).toBe(password);
    expect(mail?.loginUrl).toContain("grace");
    expect(mail?.passwordSet).toBe(true);
  });

  it("marks the admin active, with no invitation left pending", async () => {
    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    const admins = await rows("SELECT workos_user_id, status FROM church_admins");
    expect(admins[0]?.["workos_user_id"]).toBe(NEW_ID);
    expect(admins[0]?.["status"]).toBe("active");
  });

  it("reports a failed login creation instead of claiming success", async () => {
    vi.mocked(createHeadlessWorkosUser).mockResolvedValue({
      ok: false,
      error: "WorkOS refused the account.",
    } as never);
    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    if (!result.ok) throw new Error(result.error);
    expect(result.steps).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "warning" }),
    );
    // Nothing was mailed: there was no password to hand over.
    expect(sendPortalWelcomeEmail).not.toHaveBeenCalled();
  });

  it("reports a lookup that failed, and still creates one login", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: false, error: "WorkOS is down." } as never);
    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);
    if (!result.ok) throw new Error(result.error);
    expect(result.steps).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "warning" }),
    );
    expect(createHeadlessWorkosUser).toHaveBeenCalledTimes(1);
    expect(sendPortalWelcomeEmail).toHaveBeenCalledTimes(1);
  });
});

describe("guardrails on the same address", () => {
  it("refuses a second admin row for an address the church already has", async () => {
    await client.execute({
      sql: "INSERT INTO church_admins (id, church_id, email, full_name, status) VALUES (?, ?, ?, ?, ?)",
      args: ["adm_grace_01", CHURCH.id, EMAIL, "John Pastor", "active"],
    });

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("already an admin of this church");
  });

  it("refuses to move an admin onto an address that belongs to another login", async () => {
    // One address, two logins is the exact state the Logins screen repairs. Refusing
    // here means the console cannot create that state by editing.
    await client.execute({
      sql: "INSERT INTO church_admins (id, church_id, email, full_name, status, workos_user_id) VALUES (?, ?, ?, ?, ?, ?)",
      args: ["adm_grace_01", CHURCH.id, "old.address@example.test", "John Pastor", "active", "user_old"],
    });
    await client.execute({
      sql: "INSERT INTO people (id, church_id, email, full_name, status, workos_user_id) VALUES (?, ?, ?, ?, ?, ?)",
      args: ["ppl_other_01", "cch_other_01", "taken@example.test", "Someone Else", "active", "user_someone"],
    });

    const result = await updateTenantAdmin(CHURCH.id, "adm_grace_01", {
      fullName: "John Pastor",
      email: "taken@example.test",
      phone: null,
      title: "Senior Pastor",
      status: "active",
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("already signs in with a different account");
  });

  it("allows the same address on the same identity in another church", async () => {
    // The normal, desirable case: one login, several churches.
    await client.execute({
      sql: "INSERT INTO church_admins (id, church_id, email, full_name, status, workos_user_id) VALUES (?, ?, ?, ?, ?, ?)",
      args: ["adm_grace_01", CHURCH.id, "old.address@example.test", "John Pastor", "active", "user_john"],
    });
    await client.execute({
      sql: "INSERT INTO church_admins (id, church_id, email, full_name, status, workos_user_id) VALUES (?, ?, ?, ?, ?, ?)",
      args: ["adm_other_01", "cch_other_01", "taken@example.test", "John Pastor", "active", "user_john"],
    });

    const result = await updateTenantAdmin(CHURCH.id, "adm_grace_01", {
      fullName: "John Pastor",
      email: "taken@example.test",
      phone: null,
      title: "Senior Pastor",
      status: "active",
    });

    expect(result.ok).toBe(true);
  });
});
