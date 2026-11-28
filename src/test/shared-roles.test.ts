import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  createHeadlessWorkosUser,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
} from "@/lib/workos.server";
import {
  accessWorkspace,
  effectivePersonAccess,
  saveAccessRole,
} from "@/features/permissions/permissions.server";
import {
  roleIsOwnedBy,
  sharedRoleRefusal,
  type AccessRole,
} from "@/features/permissions/permissions-directory";
import { policyKeyForResource } from "@/features/permissions/organization-access.server";
import { grantableRoleOptions } from "@/features/access-provisioning/role-options";
import { provisionMemberAccess } from "@/features/access-provisioning/provisioning.server";

// A church in an organization should not have to retype the same role in every
// one of its units. YES TEAM created "Youth Officers"; JCFBCHURCH, its mother,
// should be able to hand that role to its own people without copying it.
//
// Two things make that safe rather than reckless:
//
//   - a shared role is *handed out*, never rewritten here. Its grants stay filed
//     under the church that created it, so there is one place to change them and
//     two screens can never fight over one row;
//   - the sharing is the `roles` agreement subject, so a church that closes it
//     sees only its own roles, and a restricted unit is never read across.
//
// The cases below cover the allowed case, the closed case, and the wrong-church
// case, because a permission surface that only proves the happy path is
// unfinished.

const MOTHER = { id: "cch_mother", slug: "mother", name: "JCFBCHURCH" };
const DAUGHTER = { id: "cch_daughter", slug: "daughter", name: "YES TEAM" };
const OUTSIDER = { id: "cch_outsider", slug: "outsider", name: "Some Other Church" };

const YOUTH_ROLE = { id: "rol_mother_youth", slug: "youth-officers", name: "Youth Officers" };
const USHER_ROLE = { id: "rol_daughter_usher", slug: "usher", name: "Ushers" };

function role(patch: Partial<AccessRole> = {}): AccessRole {
  return {
    id: "rol_x",
    slug: "x",
    name: "X",
    description: "",
    grants: [],
    ...patch,
  };
}

describe("who owns a role", () => {
  it("owns the roles filed under this church", () => {
    expect(roleIsOwnedBy(role({ churchId: DAUGHTER.id }), DAUGHTER.id)).toBe(true);
  });

  it("does not own a role another church created", () => {
    expect(roleIsOwnedBy(role({ churchId: MOTHER.id }), DAUGHTER.id)).toBe(false);
  });

  it("treats a role with no recorded owner as this church's own", () => {
    // Every row that existed before sharing had no owner, and those are this
    // church's roles. Reading them as somebody else's would lock a church out.
    expect(roleIsOwnedBy(role(), DAUGHTER.id)).toBe(true);
  });
});

describe("the sentence for editing someone else's role", () => {
  it("names the role and the church that owns it", () => {
    const message = sharedRoleRefusal(
      role({ name: "Youth Officers", churchId: MOTHER.id, churchName: MOTHER.name }),
    );

    expect(message).toContain("Youth Officers");
    expect(message).toContain("JCFBCHURCH");
    expect(message).toContain("hand it out");
  });

  it("still reads properly when the owner is unknown", () => {
    expect(sharedRoleRefusal(role({ name: "Youth Officers" }))).toContain("another church");
  });
});

describe("the agreement subject roles are shared under", () => {
  it("maps the roles resource to its own subject", () => {
    expect(policyKeyForResource("roles")).toBe("roles");
  });

  it("does not let one role resource borrow another subject", () => {
    // A role is not a membership record: sharing the register must never imply
    // sharing the roles, and the reverse is true too.
    expect(policyKeyForResource("membership")).toBe("member_registry");
  });
});

describe("a shared role never collides with the church's own", () => {
  it("keeps the church's own role when both carry the same slug", () => {
    const options = grantableRoleOptions([
      { slug: "youth-officers", name: "Youth Officers" },
      { slug: "youth-officers", name: "Youth Officers (mother)" },
    ]);

    expect(options).toHaveLength(1);
    expect(options[0]?.name).toBe("Youth Officers");
  });
});

// ---------------------------------------------------------------------------
// The same rules against real tables.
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

const MODULES = JSON.stringify(["dashboard", "membership", "events", "attendance", "users-roles"]);

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["organizations", schema.organizations],
  ["organizational_policies", schema.organizationalPolicies],
  ["roles", schema.roles],
  ["role_permissions", schema.rolePermissions],
  ["people", schema.people],
  ["person_role_assignments", schema.personRoleAssignments],
  ["user_permission_overrides", schema.userPermissionOverrides],
  ["module_heads", schema.moduleHeads],
  ["custom_permissions", schema.customPermissions],
  ["audit_logs", schema.auditLogs],
  ["church_members", schema.churchMembers],
  ["church_admins", schema.churchAdmins],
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

async function seedChurch(input: {
  church: { id: string; slug: string; name: string };
  organizationId: string | null;
  createdAt: string;
}) {
  await insert(
    `INSERT INTO churches (id, slug, name, status, organization_id, enabled_modules, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.church.id,
      input.church.slug,
      input.church.name,
      "active",
      input.organizationId,
      MODULES,
      input.createdAt,
    ],
  );
}

async function seedRole(id: string, churchId: string, slug: string, name: string) {
  await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
    id,
    churchId,
    slug,
    name,
  ]);
}

async function seedGrant(id: string, churchId: string, roleId: string, resource: string, action: string) {
  await insert(
    "INSERT INTO role_permissions (id, church_id, role_id, resource, action) VALUES (?, ?, ?, ?, ?)",
    [id, churchId, roleId, resource, action],
  );
}

async function seed() {
  await insert("INSERT INTO organizations (id, name, governance) VALUES (?, ?, ?)", [
    "org_1",
    "Jesus Christ Forever Blessed",
    "centralized",
  ]);
  // A second organization, so "shares an organization" is a real test and not
  // something every church happens to pass.
  await insert("INSERT INTO organizations (id, name, governance) VALUES (?, ?, ?)", [
    "org_2",
    "Another Fellowship",
    "centralized",
  ]);

  await seedChurch({ church: MOTHER, organizationId: "org_1", createdAt: "2026-01-01T00:00:00.000Z" });
  await seedChurch({ church: DAUGHTER, organizationId: "org_1", createdAt: "2026-01-02T00:00:00.000Z" });
  await seedChurch({ church: OUTSIDER, organizationId: "org_2", createdAt: "2026-01-03T00:00:00.000Z" });

  await seedRole(YOUTH_ROLE.id, MOTHER.id, YOUTH_ROLE.slug, YOUTH_ROLE.name);
  await seedGrant("rg_mother_1", MOTHER.id, YOUTH_ROLE.id, "attendance", "read");
  await seedGrant("rg_mother_2", MOTHER.id, YOUTH_ROLE.id, "membership", "read");
  await seedRole(USHER_ROLE.id, DAUGHTER.id, USHER_ROLE.slug, USHER_ROLE.name);
  await seedGrant("rg_daughter_1", DAUGHTER.id, USHER_ROLE.id, "events", "read");
  // The outsider holds a role with the same name, to prove organization — not a
  // name match — is what opens a shared role.
  await seedRole("rol_outsider_youth", OUTSIDER.id, YOUTH_ROLE.slug, YOUTH_ROLE.name);
  await seedGrant("rg_outsider_1", OUTSIDER.id, "rol_outsider_youth", "attendance", "read");

  await insert(
    `INSERT INTO people (id, church_id, full_name, status, role_slug, email, workos_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["ppl_daughter_01", DAUGHTER.id, "Joyful Papilla", "active", YOUTH_ROLE.slug, "joyful@example.test", "user_joyful"],
  );
  await insert(
    "INSERT INTO person_role_assignments (id, church_id, person_id, role_id) VALUES (?, ?, ?, ?)",
    ["pra_daughter_01", DAUGHTER.id, "ppl_daughter_01", YOUTH_ROLE.id],
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [] } } as never);
  vi.mocked(createHeadlessWorkosUser).mockResolvedValue({ ok: true, data: { id: "user_x" } } as never);
  vi.mocked(updateHeadlessWorkosPassword).mockResolvedValue({ ok: true, data: { id: "user_x" } } as never);
  await seed();
});

afterEach(() => {
  client.close();
});

describe("a sister church's roles in the access screen", () => {
  it("lists the mother's role, saying which church owns it", async () => {
    const workspace = await accessWorkspace(DAUGHTER.id, { withSharedRoles: true });

    const youth = workspace.roles.find((row) => row.id === YOUTH_ROLE.id);
    expect(youth?.name).toBe("Youth Officers");
    expect(youth?.churchName).toBe(MOTHER.name);
    // Its grants travel with it, or handing it out would grant nothing.
    expect(youth?.grants.map((grant) => grant.resource)).toContain("attendance");
  });

  it("keeps the church's own roles when it asks for them too", async () => {
    const workspace = await accessWorkspace(DAUGHTER.id, { withSharedRoles: true });

    expect(workspace.roles.map((row) => row.id)).toContain(USHER_ROLE.id);
    expect(workspace.roles.map((row) => row.id)).toContain(YOUTH_ROLE.id);
  });

  it("never offers a role from another organization, even with the same name", async () => {
    const workspace = await accessWorkspace(DAUGHTER.id, { withSharedRoles: true });

    expect(workspace.roles.map((row) => row.id)).not.toContain("rol_outsider_youth");
  });

  it("pays nothing for shared roles when nobody asked for them", async () => {
    // A permission check runs on every protected request; it must not carry the
    // cost of listing what a screen might want to show.
    const workspace = await accessWorkspace(DAUGHTER.id);

    expect(workspace.roles.map((row) => row.id)).toEqual([USHER_ROLE.id]);
  });

  it("hides the sister's roles when this church closed the subject", async () => {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state)
       VALUES (?, ?, ?, ?, ?)`,
      ["pol_1", "org_1", DAUGHTER.id, "roles", "restricted"],
    );

    const workspace = await accessWorkspace(DAUGHTER.id, { withSharedRoles: true });

    expect(workspace.roles.map((row) => row.id)).toEqual([USHER_ROLE.id]);
  });

  it("hides them when the organization closed the subject below it", async () => {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state)
       VALUES (?, ?, ?, ?, ?)`,
      ["pol_2", "org_1", null, "roles", "restricted"],
    );

    const workspace = await accessWorkspace(DAUGHTER.id, { withSharedRoles: true });

    expect(workspace.roles.map((row) => row.id)).toEqual([USHER_ROLE.id]);
  });
});

describe("editing a role another church owns", () => {
  it("refuses in a sentence naming the role and its church", async () => {
    await expect(
      saveAccessRole(
        DAUGHTER.id,
        { id: YOUTH_ROLE.id, name: "Youth Officers", description: "", grants: [] },
        "admin@example.test",
      ),
    ).rejects.toThrow(/Youth Officers belongs to JCFBCHURCH/);
  });

  it("leaves the owning church's grants exactly as they were", async () => {
    await expect(
      saveAccessRole(
        DAUGHTER.id,
        {
          id: YOUTH_ROLE.id,
          name: "Hijacked",
          description: "",
          grants: [{ resource: "finance", action: "approve" }],
        },
        "admin@example.test",
      ),
    ).rejects.toThrow();

    const kept = await rows(`SELECT resource FROM role_permissions WHERE role_id = '${YOUTH_ROLE.id}'`);
    expect(kept.map((row) => row["resource"]).sort()).toEqual(["attendance", "membership"]);
    const named = await rows(`SELECT name FROM roles WHERE id = '${YOUTH_ROLE.id}'`);
    expect(named[0]?.["name"]).toBe("Youth Officers");
  });

  it("still lets the church edit its own role", async () => {
    await saveAccessRole(
      DAUGHTER.id,
      {
        id: USHER_ROLE.id,
        name: "Door Keepers",
        description: "",
        grants: [{ resource: "events", action: "read" }],
      },
      "admin@example.test",
    );

    const renamed = await rows(`SELECT name FROM roles WHERE id = '${USHER_ROLE.id}'`);
    expect(renamed[0]?.["name"]).toBe("Door Keepers");
  });
});

describe("a person seated with a sister church's role", () => {
  it("gets the modules that role grants", async () => {
    const decision = await effectivePersonAccess(
      DAUGHTER.id,
      "ppl_daughter_01",
      "attendance",
      "read",
    );

    expect(decision.allowed).toBe(true);
  });

  it("is refused the moment the church closes the roles subject", async () => {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state)
       VALUES (?, ?, ?, ?, ?)`,
      ["pol_3", "org_1", DAUGHTER.id, "roles", "restricted"],
    );

    const decision = await effectivePersonAccess(
      DAUGHTER.id,
      "ppl_daughter_01",
      "attendance",
      "read",
    );

    expect(decision.allowed).toBe(false);
  });
});

describe("giving portal access with a shared role", () => {
  async function addMember() {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_daughter_02", DAUGHTER.id, "CCOS-2026-00099", "Khazumee", "Balinton", "khazumee@example.test", "active"],
    );
  }

  it("hands out the mother's role, leaving its grants where they live", async () => {
    await addMember();

    const result = await provisionMemberAccess(
      DAUGHTER.id,
      {
        memberId: "mem_daughter_02",
        email: "khazumee@example.test",
        password: "Harbor-Reader-2026",
        roleSlug: YOUTH_ROLE.slug,
      },
      "dev-console",
    );

    expect(result.person.roleSlug).toBe(YOUTH_ROLE.slug);
    const assigned = await rows(`SELECT role_id FROM person_role_assignments WHERE person_id = '${result.person.id}'`);
    expect(assigned[0]?.["role_id"]).toBe(YOUTH_ROLE.id);
  });

  it("refuses that role once the church has closed the subject", async () => {
    await addMember();
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state)
       VALUES (?, ?, ?, ?, ?)`,
      ["pol_4", "org_1", DAUGHTER.id, "roles", "restricted"],
    );

    await expect(
      provisionMemberAccess(
        DAUGHTER.id,
        {
          memberId: "mem_daughter_02",
          email: "khazumee@example.test",
          password: "Harbor-Reader-2026",
          roleSlug: YOUTH_ROLE.slug,
        },
        "dev-console",
      ),
    ).rejects.toThrow(/nobody was given access/);
  });
});
