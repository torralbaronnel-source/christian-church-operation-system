// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  updateHeadlessWorkosPassword,
  updateWorkosUserProfile,
} from "@/lib/workos.server";
import { setTenantAdminPassword } from "@/lib/churches.server";

// A password and an unaccepted invitation cannot both be true.
//
// A real tenant showed the cost: WorkOS created the admin's identity from an
// invitation that was never accepted, so it held no password and no name. The
// console kept reading the stored invitation id as "invited" while the admin was
// live, and the identity stayed nameless in WorkOS beside a full name in CCOS.
//
// Invitations are now retired outright: this platform never sends one, so setting
// a password settles the identity and clears the legacy invitation reference
// locally, with no WorkOS invitation call at all.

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
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));
vi.mock("@/features/membership/membership.server", () => ({ createMember: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "Youth and Empowered Soulwinning Team" };
const ADMIN = {
  id: "adm_yesteam_01",
  fullName: "Joyful Papilla",
  email: "papillajoyful@example.test",
  workosUserId: "user_invited_01",
  workosInvitationId: "invitation_pending_01",
};

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_admins", schema.churchAdmins],
  ["people", schema.people],
  ["church_members", schema.churchMembers],
  ["audit_logs", schema.auditLogs],
  ["login_identities", schema.loginIdentities],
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

async function insert(sql: string, args: Array<string | null>) {
  await client.execute({ sql, args });
}

async function rows(sql: string): Promise<Array<Record<string, unknown>>> {
  const result = await client.execute(sql);
  return result.rows as unknown as Array<Record<string, unknown>>;
}

/** A church whose admin was invited, never accepted, and now holds a password. */
async function seed() {
  await insert("INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)", [
    CHURCH.id,
    CHURCH.slug,
    CHURCH.name,
    "active",
  ]);
  await insert(
    `INSERT INTO church_admins (id, church_id, full_name, email, title, status, workos_user_id, workos_invitation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      ADMIN.id,
      CHURCH.id,
      ADMIN.fullName,
      ADMIN.email,
      "Tenant Owner",
      "invited",
      ADMIN.workosUserId,
      ADMIN.workosInvitationId,
    ],
  );
  await insert(
    `INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["ppl_yesteam_01", CHURCH.id, ADMIN.workosUserId, ADMIN.fullName, ADMIN.email, "church-admin", "invited"],
  );
}

async function setPassword(password = "Faith-8392-Praise!") {
  const result = await setTenantAdminPassword(CHURCH.id, ADMIN.id, password);
  if (!result.ok) throw new Error(`expected success, got: ${result.error}`);
  return result;
}

beforeEach(async () => {
  vi.mocked(updateHeadlessWorkosPassword).mockResolvedValue({ ok: true, data: { id: ADMIN.workosUserId } });
  vi.mocked(updateWorkosUserProfile).mockResolvedValue({ ok: true, data: { id: ADMIN.workosUserId } });

  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  await seed();
});

afterEach(async () => {
  vi.clearAllMocks();
  client.close();
});

describe("setting an admin password settles the identity", () => {
  it("clears the legacy invitation reference without asking WorkOS", async () => {
    await setPassword();

    // The password is the access, so the identity is set and the stored invitation
    // id is dropped locally. No invitation endpoint is called, because this
    // platform no longer sends or withdraws invitations.
    expect(updateHeadlessWorkosPassword).toHaveBeenCalled();
    const admins = await rows("SELECT workos_invitation_id FROM church_admins");
    expect(admins[0]?.["workos_invitation_id"]).toBeNull();
  });

  it("reports the cleared reference on its own line", async () => {
    const result = await setPassword();

    expect(result.steps).toContainEqual(
      expect.objectContaining({ id: "workos-invitation", status: "ok" }),
    );
  });

  it("writes the admin's name onto the identity WorkOS showed as nameless", async () => {
    await setPassword();

    expect(updateWorkosUserProfile).toHaveBeenCalledWith(ADMIN.workosUserId, {
      firstName: "Joyful",
      lastName: "Papilla",
    });
  });

  it("writes no invitation line at all when the row never held one", async () => {
    await client.execute("UPDATE church_admins SET workos_invitation_id = NULL");

    const result = await setPassword();

    expect(result.steps ?? []).not.toContainEqual(
      expect.objectContaining({ id: "workos-invitation" }),
    );
    const admins = await rows("SELECT status FROM church_admins");
    expect(admins[0]?.["status"]).toBe("active");
  });

  it("files an invited admin as active once they hold a password", async () => {
    await setPassword();

    const admins = await rows("SELECT status FROM church_admins");
    expect(admins[0]?.["status"]).toBe("active");
  });

  it("never reopens a suspended admin just because a password was set", async () => {
    await client.execute("UPDATE church_admins SET status = 'suspended'");

    await setPassword();

    const admins = await rows("SELECT status FROM church_admins");
    expect(admins[0]?.["status"]).toBe("suspended");
  });

  it("keeps the password when the identity name cannot be updated", async () => {
    vi.mocked(updateWorkosUserProfile).mockResolvedValue({ ok: false, error: "WorkOS is down." });

    const result = await setPassword();

    expect(result.steps).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "warning" }),
    );
    const admins = await rows("SELECT status FROM church_admins");
    expect(admins[0]?.["status"]).toBe("active");
  });
});
