// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { createWorkosOrganization, findWorkosStaff, inviteAdmin } from "@/lib/workos.server";
import { inviteChurchAdmin } from "@/lib/churches.server";

// Identity is global, a church is not.
//
// A pastor who already signs in to one church is asked to run a second one. The
// church-creation path invited that address again every time, so WorkOS minted
// a second account for one person and the church they already held — and the
// login they own — were left behind. The lookup now runs first: an identity that
// exists is linked to the new church, with no second invitation.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  updateWorkosUserProfile: vi.fn(),
  revokeInvitation: vi.fn(),
  createWorkosOrganization: vi.fn(),
  inviteAdmin: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const EMAIL = "pastor.john@example.test";
const WORKOS_ID = "user_john_existing";
const CHURCH = { id: "cch_grace_02", slug: "grace", name: "Grace Fellowship" };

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
  // A church with no stored organization gets one created first; without a
  // answer the provisioning stops before it ever reaches the identity lookup.
  vi.mocked(createWorkosOrganization).mockResolvedValue({
    ok: true,
    data: { id: "org_grace_01" },
  } as never);
  await seed();
});

afterEach(() => {
  client.close();
});

describe("adding an admin who already signs in elsewhere", () => {
  it("links the existing identity instead of sending another invitation", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: WORKOS_ID, email: EMAIL, email_verified: true }] },
    } as never);

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    expect(result.ok).toBe(true);
    expect(inviteAdmin).not.toHaveBeenCalled();
  });

  it("records the shared login on the admin row as already active", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: WORKOS_ID, email: EMAIL, email_verified: true }] },
    } as never);

    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    const admins = await rows("SELECT workos_user_id, status, workos_invitation_id FROM church_admins");
    expect(admins[0]?.["workos_user_id"]).toBe(WORKOS_ID);
    expect(admins[0]?.["status"]).toBe("active");
    expect(admins[0]?.["workos_invitation_id"]).toBeNull();
  });

  it("carries that identity onto the new church's own roll", async () => {
    // Without the link on the people row, the picker cannot find this church and
    // the same password opens only the first one.
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: WORKOS_ID, email: EMAIL, email_verified: true }] },
    } as never);

    await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    const people = await rows("SELECT workos_user_id, role_slug, status FROM people");
    expect(people[0]?.["workos_user_id"]).toBe(WORKOS_ID);
    expect(people[0]?.["role_slug"]).toBe("church-admin");
    expect(people[0]?.["status"]).toBe("active");
  });

  it("says on its own line that the login was linked, not invited", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: WORKOS_ID, email: EMAIL, email_verified: true }] },
    } as never);

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    if (!result.ok) throw new Error(result.error);
    expect(result.steps ?? []).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "ok" }),
    );
    expect((result.steps ?? []).some((step) => step.id === "workos-invitation")).toBe(false);
  });
});

describe("adding an admin WorkOS has never seen", () => {
  it("still sends the first invitation", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [] } } as never);
    vi.mocked(inviteAdmin).mockResolvedValue({
      ok: true,
      data: { id: "invitation_new", user_id: "user_pending" },
    } as never);

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    expect(inviteAdmin).toHaveBeenCalledTimes(1);
    if (!result.ok) throw new Error(result.error);
    const admins = await rows("SELECT status, workos_user_id, workos_invitation_id FROM church_admins");
    expect(admins[0]?.["status"]).toBe("invited");
    expect(admins[0]?.["workos_invitation_id"]).toBe("invitation_new");
  });

  it("reports a lookup that failed instead of pretending nobody exists", async () => {
    // A failed lookup is not a reason to mint a duplicate account silently: the
    // invitation still goes out, but the warning names what went wrong.
    vi.mocked(findWorkosStaff).mockResolvedValue({ ok: false, error: "WorkOS is down." } as never);
    vi.mocked(inviteAdmin).mockResolvedValue({ ok: true, data: { id: "invitation_fallback" } } as never);

    const result = await inviteChurchAdmin(CHURCH.id, ADMIN_INPUT);

    if (!result.ok) throw new Error(result.error);
    expect(result.steps).toContainEqual(
      expect.objectContaining({ id: "workos-identity", status: "warning" }),
    );
    expect(inviteAdmin).toHaveBeenCalledTimes(1);
  });
});
