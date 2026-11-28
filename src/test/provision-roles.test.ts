// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  createHeadlessWorkosUser,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
} from "@/lib/workos.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { provisionMemberAccess } from "@/features/access-provisioning/provisioning.server";
import {
  grantableRoleOptions,
  initialRoleSlug,
  unknownRoleMessage,
} from "@/features/access-provisioning/role-options";

// A church created its own role — YES TEAM's "Youth Officers" — and it never
// appeared in "Give a member portal access", because that picker listed the five
// built-in roles from code rather than the church's own rows. Two further faults
// sat behind it: the picker started on the slug "member", which two of the three
// live churches never seeded (so the select showed "Church Admin" while posting
// "member"), and the grant skipped the role assignment silently when the slug was
// unknown — handing out a seat that opened nothing.
//
// The live YES TEAM roles, read from production:
//   associate-pastor, church-admin, custom-1047…->Youth Officers, finance-officer,
//   member, ministry-leader, senior-pastor, usher

const YES_TEAM_ROLES = [
  { slug: "associate-pastor", name: "Associate Pastor" },
  { slug: "church-admin", name: "Church Admin" },
  { slug: "custom-104758d8-0147-4b40-b489-fb476ae8bb4c", name: "Youth Officers" },
  { slug: "finance-officer", name: "Finance Officer" },
  { slug: "member", name: "Member" },
  { slug: "ministry-leader", name: "Department Head" },
  { slug: "senior-pastor", name: "Senior Pastor" },
  { slug: "usher", name: "Ushers" },
];

const JCFBC_ROLES = [
  { slug: "associate-pastor", name: "Associate Pastor" },
  { slug: "church-admin", name: "Church Admin" },
  { slug: "ministry-leader", name: "Department Head" },
  { slug: "senior-pastor", name: "Senior Pastor" },
  { slug: "usher", name: "Ushers" },
];

describe("the roles a church can hand out", () => {
  it("includes the church's own roles, not just the ones built into the code", () => {
    const options = grantableRoleOptions(YES_TEAM_ROLES);

    expect(options.map((role) => role.slug)).toContain(
      "custom-104758d8-0147-4b40-b489-fb476ae8bb4c",
    );
    expect(options.map((role) => role.name)).toContain("Youth Officers");
  });

  it("keeps the familiar order first and files a church's own roles after them", () => {
    // Built-in roles keep their familiar order; everything else follows by the
    // name the church sees, so the list reads like a list and not like a slug dump.
    expect(grantableRoleOptions(YES_TEAM_ROLES).map((role) => role.slug)).toEqual([
      "church-admin",
      "senior-pastor",
      "associate-pastor",
      "ministry-leader",
      "usher",
      "finance-officer",
      "member",
      "custom-104758d8-0147-4b40-b489-fb476ae8bb4c",
    ]);
  });

  it("shows the name the church chose, not the built-in label", () => {
    const options = grantableRoleOptions([
      { slug: "usher", name: "Door Keepers" },
      { slug: "church-admin", name: "Lead Steward" },
    ]);

    expect(options).toEqual([
      { slug: "church-admin", name: "Lead Steward" },
      { slug: "usher", name: "Door Keepers" },
    ]);
  });

  it("offers nothing for a church whose roles are not loaded yet", () => {
    expect(grantableRoleOptions([])).toEqual([]);
  });

  it("never offers an empty slug", () => {
    expect(grantableRoleOptions([{ slug: "  ", name: "Ghost" }])).toEqual([]);
  });

  it("names a role that has no label by its slug rather than a blank row", () => {
    expect(grantableRoleOptions([{ slug: "youth-officer", name: "   " }])).toEqual([
      { slug: "youth-officer", name: "youth-officer" },
    ]);
  });
});

describe("which role the picker starts on", () => {
  it("starts on Church Admin when the church has it", () => {
    expect(initialRoleSlug(grantableRoleOptions(YES_TEAM_ROLES))).toBe("church-admin");
  });

  it("never starts on a role the church does not have", () => {
    // The old default was "member"; JCFBCHURCH has no such row, so the form
    // showed one role and posted another.
    const options = grantableRoleOptions(JCFBC_ROLES);
    expect(options.map((role) => role.slug)).not.toContain("member");
    expect(initialRoleSlug(options)).toBe("church-admin");
  });

  it("falls back to the first role when a church has none of the built-in ones", () => {
    expect(initialRoleSlug(grantableRoleOptions([{ slug: "youth-officer", name: "Youth" }]))).toBe(
      "youth-officer",
    );
  });

  it("starts empty when there is nothing to choose", () => {
    expect(initialRoleSlug([])).toBe("");
  });
});

describe("the sentence for a role that does not exist", () => {
  it("names the role and the church, and says nobody was given access", () => {
    const message = unknownRoleMessage("youth-officer", "YES TEAM");

    expect(message).toContain("youth-officer");
    expect(message).toContain("YES TEAM");
    expect(message).toContain("nobody was given access");
  });

  it("still reads properly with no church name to add", () => {
    expect(unknownRoleMessage("ghost")).toContain('There is no "ghost" role');
  });
});

// ---------------------------------------------------------------------------
// The same two rules against real tables.
// ---------------------------------------------------------------------------

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "YES TEAM" };
const MEMBER = {
  id: "mem_yesteam_016",
  permanentMemberNo: "CCOS-2026-00016",
  firstName: "Khazumee",
  lastName: "Balinton",
  email: "khazumee@example.test",
};

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_members", schema.churchMembers],
  ["people", schema.people],
  ["church_admins", schema.churchAdmins],
  ["roles", schema.roles],
  ["person_role_assignments", schema.personRoleAssignments],
  ["audit_logs", schema.auditLogs],
  ["login_identities", schema.loginIdentities],
  ["church_relationships", schema.churchRelationships],
];

let client: Client;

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

async function seed() {
  await insert("INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)", [
    CHURCH.id,
    CHURCH.slug,
    CHURCH.name,
    "active",
  ]);
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      MEMBER.id,
      CHURCH.id,
      MEMBER.permanentMemberNo,
      MEMBER.firstName,
      MEMBER.lastName,
      MEMBER.email,
      "active",
    ],
  );
  // The live YES TEAM roles, including the one the church created itself.
  for (const [index, role] of YES_TEAM_ROLES.entries()) {
    await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
      `rol_yesteam_${index}`,
      CHURCH.id,
      role.slug,
      role.name,
    ]);
  }
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [] } } as never);
  vi.mocked(createHeadlessWorkosUser).mockResolvedValue({
    ok: true,
    data: { id: "user_created" },
  } as never);
  vi.mocked(updateHeadlessWorkosPassword).mockResolvedValue({
    ok: true,
    data: { id: "user_created" },
  } as never);
  await seed();
});

afterEach(() => {
  client.close();
});

describe("granting access with a role the church created", () => {
  it("writes that role, so the person opens the modules it grants", async () => {
    const result = await provisionMemberAccess(
      CHURCH.id,
      {
        memberId: MEMBER.id,
        email: MEMBER.email,
        password: "Harbor-Reader-2026",
        roleSlug: "custom-104758d8-0147-4b40-b489-fb476ae8bb4c",
      },
      "dev-console",
    );

    expect(result.person.roleSlug).toBe("custom-104758d8-0147-4b40-b489-fb476ae8bb4c");

    const assignments = await rows(`SELECT role_id FROM person_role_assignments`);
    expect(assignments).toHaveLength(1);
    // The church's own role id — that row is what grants the modules.
    expect(assignments[0]?.["role_id"]).toBe("rol_yesteam_2");
  });
});

describe("granting access with a role that does not exist", () => {
  it("refuses in a sentence naming the role and the church", async () => {
    await expect(
      provisionMemberAccess(
        CHURCH.id,
        {
          memberId: MEMBER.id,
          email: MEMBER.email,
          password: "Harbor-Reader-2026",
          roleSlug: "youth-officer",
        },
        "dev-console",
      ),
    ).rejects.toThrow(/youth-officer.*YES TEAM.*nobody was given access/i);
  });

  it("writes no portal row and no role assignment", async () => {
    await expect(
      provisionMemberAccess(
        CHURCH.id,
        {
          memberId: MEMBER.id,
          email: MEMBER.email,
          password: "Harbor-Reader-2026",
          roleSlug: "youth-officer",
        },
        "dev-console",
      ),
    ).rejects.toThrow();

    expect(await rows(`SELECT id FROM people`)).toEqual([]);
    expect(await rows(`SELECT id FROM person_role_assignments`)).toEqual([]);
  });

  it("creates no sign-in identity either, so no orphan login is left behind", async () => {
    await expect(
      provisionMemberAccess(
        CHURCH.id,
        {
          memberId: MEMBER.id,
          email: MEMBER.email,
          password: "Harbor-Reader-2026",
          roleSlug: "youth-officer",
        },
        "dev-console",
      ),
    ).rejects.toThrow();

    expect(vi.mocked(createHeadlessWorkosUser)).not.toHaveBeenCalled();
    expect(await rows(`SELECT id FROM login_identities`)).toEqual([]);
  });
});
