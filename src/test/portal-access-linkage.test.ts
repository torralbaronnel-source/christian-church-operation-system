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
import {
  listUnlinkedMembers,
  provisionMemberAccess,
  resetPersonPassword,
} from "@/features/access-provisioning/provisioning.server";

// The dead end a church admin hit with a real tenant: a portal row left behind
// by an invitation that never finished made the member invisible to "Give portal
// access" and refused a password with "no sign-in account yet".
//
// One rule fixes both: a sign-in account exists only once an identity is linked
// (`workos_user_id`). Until then the member is offered, and whichever screen the
// operator reaches first finishes the job — by creating the identity, or by
// adopting the one WorkOS already has for that address.
//
// The tables are built from the shipped schema itself, so a column added later
// cannot leave the fixture lying about the real row shape.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "Youth and Empowered Soulwinning Team" };
const MEMBER = {
  id: "mem_yesteam_001",
  permanentMemberNo: "CCOS-2026-00001",
  firstName: "Joyful",
  lastName: "Papilla",
  email: "papillajoyful@example.test",
};
const PERSON = {
  id: "ppl_yesteam_01",
  fullName: "Joyful Papilla",
  email: "papillajoyful@example.test",
};
const ADMIN = { id: "adm_yesteam_01", fullName: "Joyful Papilla", email: PERSON.email };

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

/** A church whose one admin was invited, never linked, and is on the roll. */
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
  // The portal row exists, but nothing points at a sign-in account yet.
  await insert(
    `INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [PERSON.id, CHURCH.id, null, PERSON.fullName, PERSON.email, "church-admin", "invited"],
  );
  await insert(
    `INSERT INTO church_admins (id, church_id, full_name, email, title, status, workos_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [ADMIN.id, CHURCH.id, ADMIN.fullName, ADMIN.email, "Tenant Owner", "invited", null],
  );
  await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
    "rol_yesteam_admin",
    CHURCH.id,
    "church-admin",
    "Church Admin",
  ]);
  await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
    "rol_yesteam_member",
    CHURCH.id,
    "member",
    "Member",
  ]);
  // The seat the unfinished invitation left behind.
  await insert(
    "INSERT INTO person_role_assignments (id, church_id, person_id, role_id) VALUES (?, ?, ?, ?)",
    ["pra_yesteam_01", CHURCH.id, PERSON.id, "rol_yesteam_admin"],
  );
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

describe("who the church can still give portal access", () => {
  it("offers the member whose invitation never finished", async () => {
    const offered = await listUnlinkedMembers(CHURCH.id);

    expect(offered.map((row) => row.id)).toEqual([MEMBER.id]);
    expect(offered[0]?.permanentMemberNo).toBe(MEMBER.permanentMemberNo);
  });

  it("hides a member once their sign-in account is linked", async () => {
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_live", PERSON.id]);

    expect(await listUnlinkedMembers(CHURCH.id)).toEqual([]);
  });

  it("never offers another church's roll", async () => {
    expect(await listUnlinkedMembers("cch_other_01")).toEqual([]);
  });
});

describe("granting portal access to a half-finished member", () => {
  it("links the row that is already there instead of making a second one", async () => {
    const result = await provisionMemberAccess(
      CHURCH.id,
      { memberId: MEMBER.id, email: MEMBER.email, password: "Harbor-Reader-2026", roleSlug: "member" },
      "dev-console",
    );

    expect(result.person.id).toBe(PERSON.id);
    expect(vi.mocked(createHeadlessWorkosUser)).toHaveBeenCalledTimes(1);

    const people = await rows(`SELECT id, workos_user_id, role_slug, status FROM people`);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({
      id: PERSON.id,
      workos_user_id: "user_created",
      role_slug: "member",
      status: "active",
    });

    // The seat chosen now is the only seat: the leftover one would have handed
    // them the church-admin modules nobody picked.
    const assignments = await rows(`SELECT role_id FROM person_role_assignments`);
    expect(assignments).toEqual([{ role_id: "rol_yesteam_member" }]);
  });

  it("still refuses an address that already signs in, and says what to do", async () => {
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_live", PERSON.id]);

    await expect(
      provisionMemberAccess(
        CHURCH.id,
        { memberId: MEMBER.id, email: MEMBER.email, password: "Harbor-Reader-2026", roleSlug: "member" },
        "dev-console",
      ),
    ).rejects.toThrow(/already signs in .*Set their password/i);
  });
});

describe("setting a password on a person with no account yet", () => {
  it("creates the identity, links both rows and hands back a password", async () => {
    const slip = await resetPersonPassword(CHURCH.id, PERSON.id, null, "dev-console");

    expect(slip.email).toBe(PERSON.email);
    expect(slip.password.length).toBeGreaterThanOrEqual(8);
    expect(vi.mocked(createHeadlessWorkosUser)).toHaveBeenCalledTimes(1);

    const people = await rows(`SELECT workos_user_id, status FROM people WHERE id = '${PERSON.id}'`);
    expect(people[0]).toMatchObject({ workos_user_id: "user_created", status: "active" });

    // The admin row for the same person follows, so the console and the portal
    // agree on who is linked instead of disagreeing about one human.
    const admins = await rows(`SELECT workos_user_id, status FROM church_admins`);
    expect(admins[0]).toMatchObject({ workos_user_id: "user_created", status: "active" });
  });

  it("adopts the identity WorkOS already has for that address", async () => {
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: "user_existing" }] },
    } as never);

    await resetPersonPassword(CHURCH.id, PERSON.id, "Harbor-Reader-2026", "dev-console");

    expect(vi.mocked(updateHeadlessWorkosPassword)).toHaveBeenCalledWith(
      "user_existing",
      "Harbor-Reader-2026",
    );
    expect(vi.mocked(createHeadlessWorkosUser)).not.toHaveBeenCalled();
    const people = await rows(`SELECT workos_user_id FROM people WHERE id = '${PERSON.id}'`);
    expect(people[0]).toMatchObject({ workos_user_id: "user_existing" });
  });

  it("takes the short path for someone already linked, asking WorkOS nothing", async () => {
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_live", PERSON.id]);

    await resetPersonPassword(CHURCH.id, PERSON.id, "Harbor-Reader-2026", "dev-console");

    expect(vi.mocked(updateHeadlessWorkosPassword)).toHaveBeenCalledWith(
      "user_live",
      "Harbor-Reader-2026",
    );
    expect(vi.mocked(findWorkosStaff)).not.toHaveBeenCalled();
    expect(vi.mocked(createHeadlessWorkosUser)).not.toHaveBeenCalled();
  });
});

// A mother church seats her daughter's people. The live complaint: Ronnel
// Torralba signs in at Yes Team, so his address counted as "already has access"
// and he could never be given a seat inside The Blessed Church.
//
describe("a mother church seating a daughter's member", () => {
  const MOTHER = { id: "cch_tbchurch_03", slug: "tbchurch", name: "The Blessed Church" };

  async function seedAsMother() {
    await insert("INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)", [
      MOTHER.id,
      MOTHER.slug,
      MOTHER.name,
      "active",
    ]);
    await insert(
      `INSERT INTO church_relationships (id, parent_church_id, child_church_id, relationship_type, status)
       VALUES (?, ?, ?, ?, ?)`,
      ["rel_tb_yt", MOTHER.id, CHURCH.id, "mother-daughter", "active"],
    );
    await insert("INSERT INTO roles (id, church_id, slug, name) VALUES (?, ?, ?, ?)", [
      "rol_tb_member",
      MOTHER.id,
      "member",
      "Member",
    ]);
  }

  it("files the seat at the mother church, on the login she already had", async () => {
    await seedAsMother();
    // She already signs in at her own church, with this exact identity.
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_shared", PERSON.id]);
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: "user_shared" }] },
    } as never);

    await provisionMemberAccess(
      MOTHER.id,
      { memberId: MEMBER.id, email: MEMBER.email, roleSlug: "member" },
      "dev-console",
    );

    // One login, two seats — not a second account for the same human.
    const seats = await rows(
      `SELECT church_id, workos_user_id FROM people WHERE email = '${MEMBER.email}' ORDER BY church_id`,
    );
    expect(seats).toEqual([
      { church_id: MOTHER.id, workos_user_id: "user_shared" },
      { church_id: CHURCH.id, workos_user_id: "user_shared" },
    ]);

    // The grant changed nothing about her membership: her CRM row is still hers.
    const roll = await rows(`SELECT church_id FROM church_members WHERE id = '${MEMBER.id}'`);
    expect(roll[0]?.["church_id"]).toBe(CHURCH.id);

    // Another church seating her must never change the password she already uses.
    expect(vi.mocked(updateHeadlessWorkosPassword)).not.toHaveBeenCalled();
    expect(vi.mocked(createHeadlessWorkosUser)).not.toHaveBeenCalled();

    // The role is the mother's own, so it grants the modules she was picked for.
    const assignments = await rows(
      `SELECT church_id, role_id FROM person_role_assignments WHERE church_id = '${MOTHER.id}'`,
    );
    expect(assignments).toEqual([{ church_id: MOTHER.id, role_id: "rol_tb_member" }]);
  });

  it("refuses to grant the same seat twice, naming the church she already opens", async () => {
    await seedAsMother();
    await insert(
      `INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["ppl_tb_ronnel", MOTHER.id, "user_shared", "Joyful Papilla", MEMBER.email, "member", "active"],
    );

    await expect(
      provisionMemberAccess(
        MOTHER.id,
        { memberId: MEMBER.id, email: MEMBER.email, roleSlug: "member" },
        "dev-console",
      ),
    ).rejects.toThrow(/already signs in at The Blessed Church/i);
  });

  // The trail has to tell a seat apart from a password replacement. Adding a door
  // to a login is ordinary; replacing the password somebody's own church handed
  // them is not, and a church should be able to see later which one happened.
  it("records that it left her password alone", async () => {
    await seedAsMother();
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_shared", PERSON.id]);
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: "user_shared" }] },
    } as never);

    const result = await provisionMemberAccess(
      MOTHER.id,
      { memberId: MEMBER.id, email: MEMBER.email, roleSlug: "member" },
      "dev-console",
    );

    // The slip must not print a password that was never set.
    expect(result.credentials.passwordSet).toBe(false);
    expect(result.credentials.password).toBe("");

    const audit = await rows(`SELECT summary, after_json FROM audit_logs`);
    expect(String(audit[0]?.["summary"])).not.toMatch(/replaced the password/i);
    expect(JSON.parse(String(audit[0]?.["after_json"]))).toMatchObject({
      passwordReplaced: false,
    });
  });

  it("records a password replacement when the operator really asked for one", async () => {
    await seedAsMother();
    await insert("UPDATE people SET workos_user_id = ? WHERE id = ?", ["user_shared", PERSON.id]);
    vi.mocked(findWorkosStaff).mockResolvedValue({
      ok: true,
      data: { data: [{ id: "user_shared" }] },
    } as never);

    const result = await provisionMemberAccess(
      MOTHER.id,
      {
        memberId: MEMBER.id,
        email: MEMBER.email,
        password: "Harbor-Reader-2026",
        roleSlug: "member",
      },
      "dev-console",
    );

    // A password the operator typed is applied — the screen said it would be.
    expect(vi.mocked(updateHeadlessWorkosPassword)).toHaveBeenCalledWith(
      "user_shared",
      "Harbor-Reader-2026",
    );
    expect(result.credentials.passwordSet).toBe(true);

    const audit = await rows(`SELECT summary, after_json FROM audit_logs`);
    expect(String(audit[0]?.["summary"])).toMatch(/replaced the password they already used/i);
    expect(JSON.parse(String(audit[0]?.["after_json"]))).toMatchObject({
      passwordReplaced: true,
    });
  });
});
