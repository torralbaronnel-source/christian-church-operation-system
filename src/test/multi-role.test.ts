import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  accessWorkspace,
  effectivePersonAccess,
  personPermissionSnapshot,
  savePersonAccess,
} from "@/features/permissions/permissions.server";
import {
  assignmentGrantsHere,
  assignmentIsLive,
  grantingAssignments,
  liveAssignments,
  liveRoleNames,
  mergedRoleGrants,
  roleNamesLabel,
  type AccessAssignment,
  type AccessRole,
} from "@/features/permissions/permissions-directory";

// One volunteer is a Treasurer, a Youth Leader and a Worship Leader at the same
// time. Until now a seat could name exactly one role, so an administrator had to
// pick one and hand-tick the other two as individual exceptions - which is what
// the exceptions list must never be used for, because an exception is an audited
// one-off, not a job.
//
// These cases cover the two halves that make multi-role safe: the merge (a person
// receives the union of every live role) and the removal (taking one role away
// takes away only what that one role gave).

const CHURCH = { id: "cch_one", slug: "one", name: "JCFBCHURCH" };

const TREASURER = { id: "rol_treasurer", slug: "treasurer", name: "Treasurer" };
const YOUTH = { id: "rol_youth", slug: "youth", name: "Youth Leader" };
const WORSHIP = { id: "rol_worship", slug: "worship", name: "Worship Leader" };
const USHER = { id: "rol_usher", slug: "usher", name: "Ushers" };

function appointment(patch: Partial<AccessAssignment> = {}): AccessAssignment {
  return {
    id: "as_x",
    roleId: TREASURER.id,
    status: "active",
    assignedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    assignedBy: "admin",
    scope: "church",
    ...patch,
  };
}

function role(patch: Partial<AccessRole> = {}): AccessRole {
  return {
    id: "rol_x",
    slug: "x",
    name: "X",
    description: "",
    grants: [],
    churchId: CHURCH.id,
    ...patch,
  };
}

const ROLES: AccessRole[] = [
  role({
    id: TREASURER.id,
    slug: TREASURER.slug,
    name: TREASURER.name,
    grants: [{ resource: "finance.tithes", action: "read" }],
  }),
  role({
    id: YOUTH.id,
    slug: YOUTH.slug,
    name: YOUTH.name,
    grants: [{ resource: "membership", action: "read" }],
  }),
  role({
    id: WORSHIP.id,
    slug: WORSHIP.slug,
    name: WORSHIP.name,
    grants: [{ resource: "events", action: "read" }],
  }),
];

describe("when an appointment counts", () => {
  it("counts an active role with no end date", () => {
    expect(assignmentIsLive(appointment(), "2026-05-01")).toBe(true);
  });

  it("gives nothing for a revoked role", () => {
    expect(assignmentIsLive(appointment({ status: "revoked" }), "2026-05-01")).toBe(false);
  });

  it("gives nothing once the term has run out", () => {
    expect(assignmentIsLive(appointment({ expiresAt: "2026-04-30" }), "2026-05-01")).toBe(false);
  });

  it("holds the office for the whole of its last day", () => {
    // A term written as 2026-05-01 is held until midnight, not until the start of
    // the day: an office ending today has not ended yet.
    expect(assignmentIsLive(appointment({ expiresAt: "2026-05-01" }), "2026-05-01")).toBe(true);
  });

  it("counts a term that has not begun to run out", () => {
    expect(assignmentIsLive(appointment({ expiresAt: "2027-01-31" }), "2026-05-01")).toBe(true);
  });
});

describe("merging what several roles give", () => {
  it("grants inside the church only for the church scope", () => {
    // A row written before scopes existed reads as `church` - that is what it meant.
    expect(assignmentGrantsHere(appointment({ scope: "" }))).toBe(true);
    expect(assignmentGrantsHere(appointment({ scope: "church" }))).toBe(true);
    expect(assignmentGrantsHere(appointment({ scope: " Church " }))).toBe(true);
    // An office held for the organization grants nothing inside a church's records.
    expect(assignmentGrantsHere(appointment({ scope: "organization" }))).toBe(false);
    // Deny by default: a misspelled scope is not quietly read as a church one.
    expect(assignmentGrantsHere(appointment({ scope: "org" }))).toBe(false);
    expect(assignmentGrantsHere(appointment({ scope: "organisation" }))).toBe(false);
  });

  it("keeps an organization-wide office listed, but out of the grants", () => {
    const person = {
      assignments: [
        appointment({ roleId: TREASURER.id }),
        appointment({ id: "as_org", roleId: YOUTH.id, scope: "organization" }),
      ],
    };

    // Both are live appointments the screen must show...
    expect(liveAssignments(person)).toHaveLength(2);
    // ...but only the church one grants, so the office cannot be mistaken for
    // tenant access.
    expect(grantingAssignments(person)).toHaveLength(1);
    expect(mergedRoleGrants(person, ROLES).grants).toEqual([
      { resource: "finance.tithes", action: "read" },
    ]);
    expect(liveRoleNames(person, ROLES)).toEqual(["Treasurer"]);
  });

  it("receives the union of every live role, not just one", () => {
    const merged = mergedRoleGrants(
      {
        assignments: [
          appointment({ id: "as_1", roleId: TREASURER.id }),
          appointment({ id: "as_2", roleId: YOUTH.id }),
          appointment({ id: "as_3", roleId: WORSHIP.id }),
        ],
      },
      ROLES,
      "2026-05-01",
    );

    expect(merged.grants).toEqual(
      expect.arrayContaining([
        { resource: "finance.tithes", action: "read" },
        { resource: "membership", action: "read" },
        { resource: "events", action: "read" },
      ]),
    );
    expect(merged.missingRoleIds).toEqual([]);
  });

  it("leaves out a role whose term has run out", () => {
    const merged = mergedRoleGrants(
      {
        assignments: [
          appointment({ id: "as_1", roleId: TREASURER.id }),
          appointment({ id: "as_2", roleId: YOUTH.id, expiresAt: "2026-04-30" }),
        ],
      },
      ROLES,
      "2026-05-01",
    );

    expect(merged.grants).toEqual([{ resource: "finance.tithes", action: "read" }]);
  });

  it("leaves out a revoked appointment", () => {
    const merged = mergedRoleGrants(
      { assignments: [appointment({ roleId: TREASURER.id, status: "revoked" })] },
      ROLES,
      "2026-05-01",
    );

    expect(merged.grants).toEqual([]);
  });

  it("reports a role it does not hold, so it can be read from its owner", () => {
    // A role belonging to a sister church is not in this church's list; the caller
    // resolves it on demand rather than silently dropping the person's access.
    const merged = mergedRoleGrants(
      { assignments: [appointment({ roleId: "rol_from_sister" })] },
      ROLES,
      "2026-05-01",
    );

    expect(merged.grants).toEqual([]);
    expect(merged.missingRoleIds).toEqual(["rol_from_sister"]);
  });

  it("counts the same role twice as once", () => {
    const merged = mergedRoleGrants(
      {
        assignments: [
          appointment({ id: "as_1", roleId: TREASURER.id }),
          appointment({ id: "as_2", roleId: TREASURER.id }),
        ],
      },
      ROLES,
      "2026-05-01",
    );

    expect(merged.grants).toEqual([{ resource: "finance.tithes", action: "read" }]);
  });
});

describe("naming the roles a person holds", () => {
  it("names the one role when there is one", () => {
    expect(roleNamesLabel(["Treasurer"])).toBe("Treasurer");
  });

  it("reads three roles as a list", () => {
    expect(roleNamesLabel(["Treasurer", "Youth Leader", "Worship Leader"])).toBe(
      "Treasurer, Youth Leader and Worship Leader",
    );
  });

  it("says so plainly when there is none", () => {
    expect(roleNamesLabel([])).toBe("No role");
  });

  it("lists only the appointments that count right now", () => {
    const live = liveAssignments(
      {
        assignments: [
          appointment({ id: "as_1", roleId: TREASURER.id }),
          appointment({ id: "as_2", roleId: YOUTH.id, status: "revoked" }),
          appointment({ id: "as_3", roleId: WORSHIP.id, expiresAt: "2020-01-01" }),
        ],
      },
      "2026-05-01",
    );

    expect(live.map((row) => row.roleId)).toEqual([TREASURER.id]);
  });
});

// ---------------------------------------------------------------------------
// The same rules against real tables.
// ---------------------------------------------------------------------------

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const MODULES = JSON.stringify([
  "dashboard",
  "membership",
  "events",
  "attendance",
  "users-roles",
  "finance",
]);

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

async function seedRole(id: string, slug: string, name: string) {
  await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
    id,
    CHURCH.id,
    slug,
    name,
  ]);
}

async function seedGrant(id: string, roleId: string, resource: string, action: string) {
  await insert(
    "INSERT INTO role_permissions (id, church_id, role_id, resource, action) VALUES (?, ?, ?, ?, ?)",
    [id, CHURCH.id, roleId, resource, action],
  );
}

async function seed() {
  await insert(
    `INSERT INTO churches (id, slug, name, status, enabled_modules, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [CHURCH.id, CHURCH.slug, CHURCH.name, "active", MODULES, "2026-01-01T00:00:00.000Z"],
  );
  await seedRole(TREASURER.id, TREASURER.slug, TREASURER.name);
  await seedGrant("g_t1", TREASURER.id, "finance.tithes", "read");
  await seedRole(YOUTH.id, YOUTH.slug, YOUTH.name);
  await seedGrant("g_y1", YOUTH.id, "membership", "read");
  await seedRole(WORSHIP.id, WORSHIP.slug, WORSHIP.name);
  await seedGrant("g_w1", WORSHIP.id, "events", "read");
  await seedRole(USHER.id, USHER.slug, USHER.name);
  await insert(
    `INSERT INTO people (id, church_id, full_name, status, role_slug)
     VALUES (?, ?, ?, ?, ?)`,
    ["ppl_01", CHURCH.id, "Juan Dela Cruz", "active", TREASURER.slug],
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  await seed();
});

afterEach(() => {
  client.close();
});

const save = (roles: Array<{ roleId: string; expiresAt?: string | null }>) =>
  savePersonAccess(
    CHURCH.id,
    "ppl_01",
    { roles, overrides: [], heads: [], reason: "Appointed by the board" },
    "admin_01",
  );

describe("a person holding several roles, against real tables", () => {
  it("receives the permissions of both roles at once", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "finance.tithes", "read")).allowed).toBe(
      true,
    );
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      true,
    );
    // A role the person does not hold still gives nothing.
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "events", "read")).allowed).toBe(false);
  });

  it("files one row per role, with who made the appointment", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }, { roleId: WORSHIP.id }]);

    const stored = await rows(
      "SELECT role_id, status, assigned_by FROM person_role_assignments ORDER BY role_id",
    );
    expect(stored).toHaveLength(3);
    expect(stored.every((row) => row["status"] === "active")).toBe(true);
    expect(stored.every((row) => row["assigned_by"] === "admin_01")).toBe(true);
  });

  it("taking one role away removes only what that role gave", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);
    await save([{ roleId: TREASURER.id }]);

    // The role that was kept still works...
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "finance.tithes", "read")).allowed).toBe(
      true,
    );
    // ...and only the removed role's permission is gone.
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      false,
    );
    expect(
      await rows("SELECT id FROM person_role_assignments WHERE person_id = 'ppl_01'"),
    ).toHaveLength(1);
  });

  it("keeps the role but stops its permissions once the term has run out", async () => {
    await save([{ roleId: TREASURER.id, expiresAt: "2020-01-01" }, { roleId: YOUTH.id }]);

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "finance.tithes", "read")).allowed).toBe(
      false,
    );
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      true,
    );
    // The lapsed appointment is still on the record, so the history reads.
    expect(
      await rows("SELECT id FROM person_role_assignments WHERE person_id = 'ppl_01'"),
    ).toHaveLength(2);
  });

  it("keeps an organization-wide office on the record without granting anything", async () => {
    // A district officer serves the organization, not this church's records. No
    // screen files one yet, so the row goes in directly; what is under test is how
    // the resolver reads it.
    await insert(
      `INSERT INTO person_role_assignments (id, church_id, person_id, role_id, status, assigned_at, assigned_by, scope)
       VALUES (?, ?, ?, ?, 'active', '2026-01-01', 'admin_01', 'organization')`,
      ["as_org", CHURCH.id, "ppl_01", YOUTH.id],
    );

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      false,
    );
    // Still an appointment on the record, so the office is visible and a save from
    // the screen cannot quietly delete it.
    expect(
      await rows("SELECT id FROM person_role_assignments WHERE person_id = 'ppl_01'"),
    ).toHaveLength(1);
    // ...but the person is not labelled with a church role they do not hold here.
    const snapshot = await personPermissionSnapshot(CHURCH.id, "ppl_01");
    expect(snapshot.roleName).toBeNull();
  });

  it("refuses a scope it does not know instead of reading it as a church role", async () => {
    await insert(
      `INSERT INTO person_role_assignments (id, church_id, person_id, role_id, status, assigned_at, assigned_by, scope)
       VALUES (?, ?, ?, ?, 'active', '2026-01-01', 'admin_01', 'org')`,
      ["as_typo", CHURCH.id, "ppl_01", YOUTH.id],
    );

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      false,
    );
  });

  it("says the roles a person holds in one line", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);

    const snapshot = await personPermissionSnapshot(CHURCH.id, "ppl_01");
    expect(snapshot.roleName).toBe("Treasurer and Youth Leader");
    expect(snapshot.permissions["finance.tithes"]?.["read"]).toBe(true);
  });

  it("still accepts the older single-role shape", async () => {
    // A screen built before multi-role sends one `roleId`; it must not stop working.
    await savePersonAccess(
      CHURCH.id,
      "ppl_01",
      { roleId: WORSHIP.id, overrides: [], heads: [], reason: "Old screen" },
      "admin_01",
    );

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "events", "read")).allowed).toBe(true);
  });

  it("refuses a role this church does not have", async () => {
    await expect(
      save([{ roleId: "rol_not_here" }]),
    ).rejects.toThrow(/another church/i);
  });

  it("gives a suspended person nothing, however many roles they hold", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);
    await insert("UPDATE people SET status = ? WHERE id = ?", ["suspended", "ppl_01"]);

    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "finance.tithes", "read")).allowed).toBe(
      false,
    );
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      false,
    );
  });

  it("still leaves an individual exception able to deny one role's permission", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);
    await savePersonAccess(
      CHURCH.id,
      "ppl_01",
      {
        roles: [{ roleId: TREASURER.id }, { roleId: YOUTH.id }],
        overrides: [{ resource: "finance.tithes", action: "read", effect: "deny" }],
        heads: [],
        reason: "Finance review in progress",
      },
      "admin_01",
    );

    // The exception wins over the role default, exactly as before.
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "finance.tithes", "read")).allowed).toBe(
      false,
    );
    expect((await effectivePersonAccess(CHURCH.id, "ppl_01", "membership", "read")).allowed).toBe(
      true,
    );
  });

  it("reads the workspace with every appointment, not just the first", async () => {
    await save([{ roleId: TREASURER.id }, { roleId: YOUTH.id }]);

    const workspace = await accessWorkspace(CHURCH.id);
    const person = workspace.people.find((row) => row.id === "ppl_01");

    expect(person?.assignments.map((row) => row.roleId).sort()).toEqual([TREASURER.id, YOUTH.id].sort());
  });
});
