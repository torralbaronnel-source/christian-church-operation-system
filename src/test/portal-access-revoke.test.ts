// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  portalChangeRefusal,
  portalStatusFor,
  type AccessPerson,
  type AccessRole,
  type AccessWorkspace,
} from "@/features/permissions/permissions-directory";
import { changePortalAccess } from "@/features/access-provisioning/portal-access.server";

// Taking portal access away is the one permission change with no undo button in
// front of an ordinary administrator, so both halves are pinned here: the rule
// that decides, and the rows the decision actually writes.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "Youth and Empowered Soulwinning Team" };
const SISTER = { id: "cch_tbchurch_03", slug: "tbchurch", name: "The Blessed Church" };

const ADMIN_ROLE_ID = "rol_yesteam_admin";
const MEMBER_ROLE_ID = "rol_yesteam_member";

/** Full user management, which is what "can let somebody in" means here. */
const adminRole: AccessRole = {
  id: ADMIN_ROLE_ID,
  slug: "church-admin",
  name: "Church Admin",
  description: "",
  grants: [
    { resource: "users-roles", action: "read" },
    { resource: "users-roles", action: "edit" },
  ],
};

const memberRole: AccessRole = {
  id: MEMBER_ROLE_ID,
  slug: "member",
  name: "Member",
  description: "",
  grants: [{ resource: "dashboard", action: "read" }],
};

function person(over: Partial<AccessPerson> & { id: string; fullName: string }): AccessPerson {
  // One appointment is filed for the role the fixture asks for, so a test that
  // gives somebody the administrator role really holds it under multi-role rules.
  const roleId = over.roleId === undefined ? MEMBER_ROLE_ID : over.roleId;
  return {
    roleSlug: "member",
    status: "active",
    roleId,
    assignments: roleId
      ? [{ id: `as_${over.id}`, roleId, status: "active", assignedAt: "", expiresAt: null, assignedBy: "", scope: "church" }]
      : [],
    overrides: [],
    heads: [],
    ...over,
  };
}

function workspace(people: AccessPerson[], roles: AccessRole[] = [adminRole, memberRole]): AccessWorkspace {
  return { churchId: CHURCH.id, roles, people };
}

describe("what a portal-access change is allowed to do", () => {
  const owner = person({ id: "ppl_01", fullName: "Joyful Papilla", roleId: ADMIN_ROLE_ID });
  const usher = person({ id: "ppl_02", fullName: "Ronnel Torralba" });

  it("refuses somebody shutting their own door", () => {
    const refusal = portalChangeRefusal({
      workspace: workspace([owner, usher]),
      personId: owner.id,
      action: "disable",
      viewerId: owner.id,
    });

    expect(refusal).toBe("That is your own access. Ask another administrator to change it.");
  });

  it("refuses removing the last person who can manage users", () => {
    const refusal = portalChangeRefusal({
      workspace: workspace([owner, usher]),
      personId: owner.id,
      action: "remove",
      viewerId: usher.id,
    });

    expect(refusal).toContain("last person who can manage users");
  });

  it("allows it once a second manager exists", () => {
    const second = person({
      id: "ppl_03",
      fullName: "Abigail Abad",
      roleId: ADMIN_ROLE_ID,
      roleSlug: "church-admin",
    });

    expect(
      portalChangeRefusal({
        workspace: workspace([owner, second, usher]),
        personId: owner.id,
        action: "remove",
        viewerId: second.id,
      }),
    ).toBeNull();
  });

  it("counts a disabled manager as gone, so their seat cannot be the safety net", () => {
    const disabledAdmin = person({
      id: "ppl_04",
      fullName: "Sleeping Admin",
      roleId: ADMIN_ROLE_ID,
      status: "suspended",
    });

    const refusal = portalChangeRefusal({
      workspace: workspace([owner, disabledAdmin]),
      personId: owner.id,
      action: "remove",
      viewerId: usher.id,
    });

    expect(refusal).toContain("last person who can manage users");
  });

  it("counts a module headship as the ability to manage users", () => {
    const headed = person({
      id: "ppl_05",
      fullName: "Appointed Head",
      heads: [{ resource: "users-roles", title: "User Manager", canDelegate: false }],
    });

    expect(
      portalChangeRefusal({
        workspace: workspace([owner, headed]),
        personId: owner.id,
        action: "remove",
        viewerId: headed.id,
      }),
    ).toBeNull();
  });

  it("refuses a person who is not on this church", () => {
    expect(
      portalChangeRefusal({
        workspace: workspace([owner]),
        personId: "ppl_stranger",
        action: "remove",
      }),
    ).toBe("That person is no longer on this church.");
  });

  it("says so when there is nothing to restore", () => {
    expect(
      portalChangeRefusal({ workspace: workspace([owner, usher]), personId: owner.id, action: "enable" }),
    ).toBe("That person can already sign in.");
  });

  it("lets a disabled person be restored by anyone", () => {
    const disabled = person({ id: "ppl_06", fullName: "Away On Leave", status: "suspended" });

    expect(
      portalChangeRefusal({
        workspace: workspace([owner, disabled]),
        personId: disabled.id,
        action: "enable",
        viewerId: disabled.id,
      }),
    ).toBeNull();
  });

  it("maps each action to the status it leaves behind", () => {
    expect(portalStatusFor("disable")).toBe("suspended");
    expect(portalStatusFor("enable")).toBe("active");
    expect(portalStatusFor("remove")).toBeNull();
  });
});

/* ------------------------------------------------------- against real tables */

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["people", schema.people],
  ["church_members", schema.churchMembers],
  ["church_admins", schema.churchAdmins],
  ["church_auth_sessions", schema.churchAuthSessions],
  ["roles", schema.roles],
  ["role_permissions", schema.rolePermissions],
  ["person_role_assignments", schema.personRoleAssignments],
  ["user_permission_overrides", schema.userPermissionOverrides],
  ["module_heads", schema.moduleHeads],
  ["custom_permissions", schema.customPermissions],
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

async function insert(sql: string, args: Array<string | number | null>) {
  await client.execute({ sql, args });
}

async function rows(sql: string): Promise<Array<Record<string, unknown>>> {
  const result = await client.execute(sql);
  return result.rows as unknown as Array<Record<string, unknown>>;
}

async function seed() {
  // A real church row always carries its enabled modules; without one every
  // module reads as off and nobody can manage users at all.
  const modules = JSON.stringify(["dashboard", "users-roles", "membership", "events", "finance"]);
  for (const church of [CHURCH, SISTER]) {
    await insert(
      "INSERT INTO churches (id, slug, name, status, enabled_modules) VALUES (?, ?, ?, ?, ?)",
      [church.id, church.slug, church.name, "active", modules],
    );
  }
  // Two managers at the open church, so removing one is allowed by the rule.
  await insert(
    `INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
    [ADMIN_ROLE_ID, CHURCH.id, "church-admin", "Church Admin", MEMBER_ROLE_ID, CHURCH.id, "member", "Member"],
  );
  for (const [index, action] of [
    ["01", "read"],
    ["02", "edit"],
  ] as const) {
    await insert(
      "INSERT INTO role_permissions (id, church_id, role_id, resource, action) VALUES (?, ?, ?, ?, ?)",
      [`rpr_${index}`, CHURCH.id, ADMIN_ROLE_ID, "users-roles", action],
    );
  }
  const people = [
    ["ppl_yesteam_01", "Joyful Papilla", "papillajoyful@example.test", "church-admin", ADMIN_ROLE_ID],
    ["ppl_yesteam_02", "Ronnel Torralba", "ronnel@example.test", "church-admin", ADMIN_ROLE_ID],
    ["ppl_yesteam_03", "Abigail Abad", "abigail@example.test", "member", MEMBER_ROLE_ID],
  ];
  for (const [index, [id, fullName, email, roleSlug, roleId]] of people.entries()) {
    await insert(
      "INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [String(id), CHURCH.id, `user_${index}`, String(fullName), String(email), String(roleSlug), "active"],
    );
    await insert(
      "INSERT INTO person_role_assignments (id, church_id, person_id, role_id) VALUES (?, ?, ?, ?)",
      [`pra_0${index}`, CHURCH.id, String(id), String(roleId)],
    );
  }
  // The member roll, which revoking must never touch.
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["mem_yesteam_002", CHURCH.id, "CCOS-2026-00002", "Ronnel", "Torralba", "ronnel@example.test", "active"],
  );
  // The console's seat board mirrors the portal rows by address.
  await insert(
    "INSERT INTO church_admins (id, church_id, full_name, email, title, status) VALUES (?, ?, ?, ?, ?, ?)",
    ["adm_yesteam_02", CHURCH.id, "Ronnel Torralba", "ronnel@example.test", "Church Administrator", "active"],
  );
  // Two live sessions for the same person: this church's, and a sister church's.
  await insert(
    "INSERT INTO church_auth_sessions (id, church_id, person_id, workos_user_id, expires_at) VALUES (?, ?, ?, ?, ?)",
    ["ses_01", CHURCH.id, "ppl_yesteam_02", "user_1", 9999999999],
  );
  await insert(
    "INSERT INTO church_auth_sessions (id, church_id, person_id, workos_user_id, expires_at) VALUES (?, ?, ?, ?, ?)",
    ["ses_02", SISTER.id, "ppl_yesteam_02", "user_1", 9999999999],
  );
  // Something on the seat to lose when the access is removed.
  await insert(
    "INSERT INTO user_permission_overrides (id, church_id, person_id, resource, action, effect, reason, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ["ovr_01", CHURCH.id, "ppl_yesteam_02", "finance.records", "read", "allow", "helps count", "dev"],
  );
  await insert(
    "INSERT INTO module_heads (id, church_id, person_id, resource, custom_title, can_delegate) VALUES (?, ?, ?, ?, ?, ?)",
    ["hed_01", CHURCH.id, "ppl_yesteam_02", "finance", "Treasurer", 0],
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  await seed();
});

afterEach(() => {
  client.close();
});

describe("disabling a portal user", () => {
  it("shuts this church's door and signs out this church only", async () => {
    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_02",
      { action: "disable", reason: "left the treasury team" },
      "ppl_yesteam_01",
      "ppl_yesteam_01",
    );

    expect(result.ok).toBe(true);
    const [person] = await rows("SELECT status FROM people WHERE id = 'ppl_yesteam_02'");
    expect(person).toMatchObject({ status: "suspended" });

    // Their sister-church session is untouched: one login, many doors.
    const sessions = await rows("SELECT id FROM church_auth_sessions ORDER BY id");
    expect(sessions).toEqual([{ id: "ses_02" }]);

    const [admin] = await rows("SELECT status FROM church_admins WHERE email = 'ronnel@example.test'");
    expect(admin).toMatchObject({ status: "locked" });

    const audit = vi.mocked(writeAudit).mock.calls[0]?.[0];
    expect(audit?.summary).toContain("Disabled portal access for Ronnel Torralba");
    expect(audit?.summary).toContain("left the treasury team");
  });

  it("keeps the member on the roll", async () => {
    await changePortalAccess(CHURCH.id, "ppl_yesteam_02", { action: "disable" }, "dev", "ppl_yesteam_01");

    const members = await rows("SELECT id FROM church_members");
    expect(members).toEqual([{ id: "mem_yesteam_002" }]);
  });

  it("can be turned back on", async () => {
    await changePortalAccess(CHURCH.id, "ppl_yesteam_02", { action: "disable" }, "dev", "ppl_yesteam_01");
    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_02",
      { action: "enable" },
      "dev",
      "ppl_yesteam_01",
    );

    expect(result.ok).toBe(true);
    const [person] = await rows("SELECT status FROM people WHERE id = 'ppl_yesteam_02'");
    expect(person).toMatchObject({ status: "active" });
    const [admin] = await rows("SELECT status FROM church_admins WHERE email = 'ronnel@example.test'");
    expect(admin).toMatchObject({ status: "active" });
  });
});

describe("removing a portal user", () => {
  it("takes the seat away and leaves the member roll alone", async () => {
    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_03",
      { action: "remove", reason: "moved to another church" },
      "dev",
      "ppl_yesteam_01",
    );

    expect(result.ok).toBe(true);
    expect(await rows("SELECT id FROM people WHERE id = 'ppl_yesteam_03'")).toEqual([]);
    expect(await rows("SELECT id FROM person_role_assignments WHERE person_id = 'ppl_yesteam_03'")).toEqual([]);
    // Membership history is not access.
    expect(await rows("SELECT id FROM church_members")).toEqual([{ id: "mem_yesteam_002" }]);
    expect(vi.mocked(writeAudit).mock.calls[0]?.[0]).toMatchObject({ action: "delete" });
  });

  it("deletes the exceptions and appointments that hung on the seat", async () => {
    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_02",
      { action: "remove" },
      "dev",
      "ppl_yesteam_01",
    );

    expect(result.ok).toBe(true);
    expect(await rows("SELECT id FROM user_permission_overrides")).toEqual([]);
    expect(await rows("SELECT id FROM module_heads")).toEqual([]);
    // This church's session goes; the sister church's stays, because removing a
    // seat here must not sign somebody out of a church that did nothing wrong.
    expect(await rows("SELECT id FROM church_auth_sessions ORDER BY id")).toEqual([{ id: "ses_02" }]);
    const [admin] = await rows("SELECT status FROM church_admins WHERE email = 'ronnel@example.test'");
    expect(admin).toMatchObject({ status: "revoked" });
  });
});

describe("refusals write nothing", () => {
  it("refuses the last person who can manage users", async () => {
    // Two managers seeded; take the second one's ability away so only one is left.
    await insert("DELETE FROM role_permissions WHERE id = 'rpr_02'", []);

    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_01",
      { action: "disable" },
      "dev",
      "ppl_yesteam_02",
    );

    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain("last person who can manage users");
    const [person] = await rows("SELECT status FROM people WHERE id = 'ppl_yesteam_01'");
    expect(person).toMatchObject({ status: "active" });
    expect(vi.mocked(writeAudit)).not.toHaveBeenCalled();
  });

  it("refuses somebody shutting their own door", async () => {
    const result = await changePortalAccess(
      CHURCH.id,
      "ppl_yesteam_01",
      { action: "remove" },
      "dev",
      "ppl_yesteam_01",
    );

    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain("your own access");
    expect(await rows("SELECT id FROM people WHERE id = 'ppl_yesteam_01'")).toHaveLength(1);
  });

  it("refuses a person who belongs to another church", async () => {
    const result = await changePortalAccess(SISTER.id, "ppl_yesteam_02", { action: "remove" }, "dev", null);

    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toBe("That person is no longer on this church.");
  });
});
