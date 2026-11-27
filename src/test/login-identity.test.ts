// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  adminAlreadyOnChurch,
  claimLoginForEmail,
  duplicateLoginReport,
  linkLoginIdentity,
  loginUses,
  repairLoginIdentity,
} from "@/lib/login-identity.server";
import { canonicalEmail, claimLogin, looksLikeEmail, repairPlan } from "@/lib/login-identity-directory";

// One email address is one login.
//
// The old system keyed people by address in WorkOS but owned every row by a
// church, so nothing recorded that the same address in two churches was the same
// login. A creation flow that skipped the lookup minted a second account, and
// because WorkOS keys on the address, the second account broke the church the
// person already signed in to.
//
// These tests hold both halves of the guardrail: the rules that decide what an
// address may be used for, and the database index that refuses a duplicate even
// when a future screen forgets to ask.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_admins", schema.churchAdmins],
  ["people", schema.people],
  ["login_identities", schema.loginIdentities],
  // The address sweep reads platform staff too: an operator who also runs a church
  // is one address, not two accounts.
  ["platform_users", schema.platformUsers],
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

async function rows(sql: string): Promise<Array<Record<string, unknown>>> {
  const result = await client.execute(sql);
  return result.rows as unknown as Array<Record<string, unknown>>;
}

async function seedChurch(churchId: string, name: string) {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)",
    args: [churchId, churchId.replace("cch_", ""), name, "active"],
  });
}

async function seedAdmin(params: {
  id: string;
  churchId: string;
  email: string;
  workosUserId: string | null;
}) {
  await client.execute({
    sql: `INSERT INTO church_admins (id, church_id, email, workos_user_id, role_slug, status)
          VALUES (?, ?, ?, ?, 'church-admin', ?)`,
    args: [
      params.id,
      params.churchId,
      params.email,
      params.workosUserId,
      params.workosUserId ? "active" : "invited",
    ],
  });
}

async function seedPerson(params: {
  id: string;
  churchId: string;
  email: string;
  workosUserId: string | null;
}) {
  await client.execute({
    sql: `INSERT INTO people (id, church_id, full_name, email, workos_user_id, role_slug, status)
          VALUES (?, ?, 'Joyful Papilla', ?, ?, 'church-admin', 'active')`,
    args: [params.id, params.churchId, params.email, params.workosUserId],
  });
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  // The guardrail itself. Created here exactly as the migration creates it, so a
  // duplicate insert fails the same way it would in production.
  await client.execute("CREATE UNIQUE INDEX login_identities_email_idx ON login_identities (email)");
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
});

afterEach(() => {
  client.close();
});

describe("canonicalEmail", () => {
  it("trims and lower-cases, so one address has one spelling", () => {
    expect(canonicalEmail("  Joyful.Papilla@Gmail.COM ")).toBe("joyful.papilla@gmail.com");
    expect(canonicalEmail(null)).toBe("");
  });

  it("refuses something that is not an address", () => {
    expect(looksLikeEmail("joyful.papilla")).toBe(false);
    expect(looksLikeEmail("a@b")).toBe(false);
    expect(looksLikeEmail("joyful@church.ph")).toBe(true);
  });
});

describe("claimLogin", () => {
  it("says a brand-new address is new", () => {
    expect(claimLogin({ email: "new@church.ph", existingWorkosUserId: null, uses: [] })).toEqual({
      verdict: "new",
    });
  });

  it("links an address that already signs in somewhere", () => {
    const claim = claimLogin({
      email: "joyful@church.ph",
      existingWorkosUserId: "user_joyful",
      uses: [{ churchId: "cch_a", churchName: "Grace", workosUserId: "user_joyful" }],
    });
    expect(claim).toEqual({
      verdict: "link",
      workosUserId: "user_joyful",
      churches: ["Grace"],
    });
  });

  it("finds the identity from the live rows when the registry has no id yet", () => {
    // A church invited this address and never accepted: the row carries no
    // registry id, but the church record already holds one.
    const claim = claimLogin({
      email: "joyful@church.ph",
      existingWorkosUserId: null,
      uses: [{ churchId: "cch_a", churchName: "Grace", workosUserId: "user_joyful" }],
    });
    expect(claim.verdict).toBe("link");
    if (claim.verdict !== "link") throw new Error("expected a link");
    expect(claim.workosUserId).toBe("user_joyful");
  });

  it("refuses an address that is not one", () => {
    const claim = claimLogin({ email: "not-an-address", existingWorkosUserId: null, uses: [] });
    expect(claim.verdict).toBe("refuse");
  });
});

describe("the unique index", () => {
  it("refuses two rows for one address", async () => {
    await client.execute({
      sql: "INSERT INTO login_identities (id, email, status) VALUES (?, ?, 'active')",
      args: ["joyful@church.ph", "joyful@church.ph"],
    });

    await expect(
      client.execute({
        sql: "INSERT INTO login_identities (id, email, status) VALUES (?, ?, 'active')",
        args: ["joyful-second", "joyful@church.ph"],
      }),
    ).rejects.toThrow();
  });

  it("records an address once, even when two churches claim it", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedAdmin({ id: "adm_a_01", churchId: "cch_a_01", email: "Joyful@church.ph", workosUserId: "user_joyful" });

    const first = await claimLoginForEmail("joyful@church.ph", "cch_a_01");
    const second = await claimLoginForEmail(" JOYFUL@church.ph ", "cch_b_01");

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const saved = await rows("SELECT email, link_count FROM login_identities");
    expect(saved).toHaveLength(1);
    expect(saved[0]?.["email"]).toBe("joyful@church.ph");
    expect(saved[0]?.["link_count"]).toBe(2);
  });

  it("keeps both churches' admin rows — the address is shared, the seat is not", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedAdmin({ id: "adm_a_01", churchId: "cch_a_01", email: "joyful@church.ph", workosUserId: "user_joyful" });
    await seedAdmin({ id: "adm_b_01", churchId: "cch_b_01", email: "joyful@church.ph", workosUserId: null });

    await claimLoginForEmail("joyful@church.ph", "cch_b_01");
    await linkLoginIdentity({ email: "joyful@church.ph", workosUserId: "user_joyful", churchId: "cch_b_01" });

    const admins = await rows("SELECT church_id FROM church_admins ORDER BY church_id");
    expect(admins.map((row) => row["church_id"])).toEqual(["cch_a_01", "cch_b_01"]);
  });
});

describe("loginUses", () => {
  it("lists every church an address already opens", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedPerson({ id: "ppl_a_01", churchId: "cch_a_01", email: "Joyful@church.ph", workosUserId: "user_joyful" });
    await seedPerson({ id: "ppl_b_01", churchId: "cch_b_01", email: "joyful@church.ph ", workosUserId: null });

    const uses = await loginUses("joyful@church.ph");
    expect(uses.map((use) => use.churchName)).toEqual(["Grace Fellowship", "The Blessed Church"]);
    expect(uses.find((use) => use.churchId === "cch_a_01")?.workosUserId).toBe("user_joyful");
  });

  it("says an address is already on a given church", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedAdmin({ id: "adm_a_01", churchId: "cch_a_01", email: "joyful@church.ph", workosUserId: null });

    expect(await adminAlreadyOnChurch("cch_a_01", " JOYFUL@church.ph ")).toBe(true);
    expect(await adminAlreadyOnChurch("cch_a_01", "someone@church.ph")).toBe(false);
  });
});

describe("duplicate repair", () => {
  it("reports an address that points at two accounts", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedPerson({ id: "ppl_a_01", churchId: "cch_a_01", email: "joyful@church.ph", workosUserId: "user_one" });
    await seedPerson({ id: "ppl_b_01", churchId: "cch_b_01", email: "joyful@church.ph", workosUserId: "user_two" });

    const report = await duplicateLoginReport();
    expect(report).toHaveLength(1);
    expect(report[0]?.email).toBe("joyful@church.ph");
    expect(report[0]?.workosUserIds.sort()).toEqual(["user_one", "user_two"]);
  });

  it("reports nothing when every address resolves to one login", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedPerson({ id: "ppl_a_01", churchId: "cch_a_01", email: "joyful@church.ph", workosUserId: "user_one" });
    await seedPerson({ id: "ppl_b_01", churchId: "cch_b_01", email: "joyful@church.ph", workosUserId: "user_one" });

    expect(await duplicateLoginReport()).toEqual([]);
  });

  it("points every church row at the kept login without deleting anything", async () => {
    await seedChurch("cch_a_01", "Grace Fellowship");
    await seedChurch("cch_b_01", "The Blessed Church");
    await seedPerson({ id: "ppl_a_01", churchId: "cch_a_01", email: "joyful@church.ph", workosUserId: "user_two" });
    await seedPerson({ id: "ppl_b_01", churchId: "cch_b_01", email: "joyful@church.ph", workosUserId: "user_one" });
    await seedAdmin({ id: "adm_b_01", churchId: "cch_b_01", email: "joyful@church.ph", workosUserId: "user_two" });

    const repaired = await repairLoginIdentity("joyful@church.ph", "user_one");
    expect(repaired.ok).toBe(true);

    const people = await rows("SELECT id, workos_user_id FROM people ORDER BY id");
    expect(people).toHaveLength(2);
    expect(people.every((row) => row["workos_user_id"] === "user_one")).toBe(true);

    const admins = await rows("SELECT workos_user_id, status FROM church_admins");
    expect(admins[0]?.["workos_user_id"]).toBe("user_one");
    expect(admins[0]?.["status"]).toBe("active");

    expect(await duplicateLoginReport()).toEqual([]);
  });

  it("refuses a repair with no login chosen", async () => {
    const repaired = await repairLoginIdentity("joyful@church.ph", "");
    expect(repaired.ok).toBe(false);
    if (repaired.ok) throw new Error("expected a refusal");
    expect(repaired.error).toBe("Pick the login to keep.");
  });

  it("keeps the first account and drops the rest in a repair plan", () => {
    expect(repairPlan({ email: " Joyful@church.ph ", seenWorkosUserIds: ["user_one", "user_two", ""] })).toEqual({
      email: "joyful@church.ph",
      keep: "user_one",
      drop: ["user_two"],
    });
  });
});
