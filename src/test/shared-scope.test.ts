import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { readScope } from "@/lib/church-scope.server";
import { churchTagFor, sharedScope } from "@/features/organization/shared-scope";

// What a church portal actually reads.
//
// The reach engine already decided whether a person may *act* in a sister church.
// Nothing decided what a list *shows*, so every screen filtered one church and a
// centralized organization behaved like two strangers. These tests pin the rule
// from both ends: the pure decision, and the real server call over a real schema.

const CHURCH_A = { churchId: "cch_a", slug: "a", name: "Alpha", organizationId: "org_one" };
const CHURCH_B = { churchId: "cch_b", slug: "b", name: "Beta", organizationId: "org_one" };
const CHURCH_C = { churchId: "cch_c", slug: "c", name: "Gamma", organizationId: "org_two" };
const LONE = { churchId: "cch_lone", slug: "lone", name: "Lonely", organizationId: null };

const everyone = [CHURCH_A, CHURCH_B, CHURCH_C, LONE];

describe("the shared scope rule", () => {
  it("reads one centralized organization as one register", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(scope.shared).toBe(true);
    // The open church is first, so a caller can print "this church" without a check.
    expect(scope.churchIds).toEqual([CHURCH_A.churchId, CHURCH_B.churchId]);
    expect(scope.churchNames).toEqual(["Alpha", "Beta"]);
    expect(scope.label).toBe("Shared with 1 church");
  });

  it("never reaches another organization, however centralized", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(scope.churchIds).not.toContain(CHURCH_C.churchId);
    expect(scope.churchIds).not.toContain(LONE.churchId);
  });

  it("leaves an independent church alone", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "independent",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(scope.shared).toBe(false);
    expect(scope.churchIds).toEqual([CHURCH_A.churchId]);
    expect(scope.reason).toContain("runs on its own");
  });

  it("lets a parent restriction win over everything", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
      parentRestricted: true,
    });
    expect(scope.shared).toBe(false);
    expect(scope.churchIds).toEqual([CHURCH_A.churchId]);
    expect(scope.label).toBe("Closed by the organization");
  });

  it("leaves out a sister that closed the subject to itself", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
      restrictedChurchIds: [CHURCH_B.churchId],
    });
    expect(scope.shared).toBe(false);
    expect(scope.churchIds).toEqual([CHURCH_A.churchId]);
  });

  it("keeps an own-church restriction to itself", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
      restrictedChurchIds: [CHURCH_A.churchId],
    });
    expect(scope.churchIds).toEqual([CHURCH_A.churchId]);
    expect(scope.reason).toContain("closed this subject to itself");
  });

  it("makes a federation ask before it shares", () => {
    const silent = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "federated",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(silent.shared).toBe(false);
    expect(silent.reason).toContain("opted in");

    const optedIn = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "federated",
      organizationId: "org_one",
      churches: everyone,
      optedInChurchIds: [CHURCH_B.churchId],
    });
    expect(optedIn.churchIds).toEqual([CHURCH_A.churchId, CHURCH_B.churchId]);
  });

  it("treats hybrid the same way and leaves unknown text centralized", () => {
    const hybrid = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "hybrid",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(hybrid.shared).toBe(false);

    const unknown = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "something-else",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(unknown.shared).toBe(true);
  });

  it("drops a sister that is not active", () => {
    const scope = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: [CHURCH_A, { ...CHURCH_B, status: "archived" }],
    });
    expect(scope.shared).toBe(false);
  });

  it("reads one church when no organization sits above it", () => {
    const scope = sharedScope({
      churchId: LONE.churchId,
      governance: "centralized",
      organizationId: null,
      churches: everyone,
    });
    expect(scope.shared).toBe(false);
    expect(scope.churchIds).toEqual([LONE.churchId]);
  });

  it("always answers with a church, even with no row to read", () => {
    const scope = sharedScope({ churchId: "cch_missing", governance: "centralized", churches: [] });
    expect(scope.churchIds).toEqual(["cch_missing"]);
    expect(scope.shared).toBe(false);
  });

  it("names a row's church only when the list spans several", () => {
    const shared = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "centralized",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(churchTagFor(shared, CHURCH_B.churchId)).toBe("Beta");
    expect(churchTagFor(shared, "cch_unknown")).toBeNull();

    const single = sharedScope({
      churchId: CHURCH_A.churchId,
      governance: "independent",
      organizationId: "org_one",
      churches: everyone,
    });
    expect(churchTagFor(single, CHURCH_A.churchId)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The real server call, over the real schema.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["organizations", schema.organizations],
  ["organizational_policies", schema.organizationalPolicies],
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

async function addOrganization(id: string, governance: string) {
  await client.execute({
    sql: "INSERT INTO organizations (id, name, governance) VALUES (?, ?, ?)",
    args: [id, id, governance],
  });
}

async function addChurch(church: {
  churchId: string;
  slug: string;
  name: string;
  organizationId: string | null;
  status?: string;
}) {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name, status, organization_id) VALUES (?, ?, ?, ?, ?)",
    args: [church.churchId, church.slug, church.name, church.status ?? "active", church.organizationId],
  });
}

async function addPolicy(
  organizationId: string,
  churchId: string | null,
  policyKey: string,
  state: string,
) {
  await client.execute({
    sql: "INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state) VALUES (?, ?, ?, ?, ?)",
    args: [`pol_${organizationId}_${churchId ?? "parent"}_${policyKey}`, organizationId, churchId, policyKey, state],
  });
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client) as never);
});

afterEach(() => {
  client.close();
  vi.clearAllMocks();
});

describe("readScope over the real schema", () => {
  it("spans both churches of a centralized organization", async () => {
    await addOrganization("org_one", "centralized");
    await addChurch(CHURCH_A);
    await addChurch(CHURCH_B);
    await addPolicy("org_one", null, "member_registry", "customized");

    const scope = await readScope(CHURCH_A.churchId, "membership");
    expect(scope.shared).toBe(true);
    expect(scope.churchIds).toEqual([CHURCH_A.churchId, CHURCH_B.churchId]);
  });

  it("stays inside one church when the organization is independent", async () => {
    await addOrganization("org_one", "independent");
    await addChurch(CHURCH_A);
    await addChurch(CHURCH_B);

    const scope = await readScope(CHURCH_A.churchId, "membership");
    expect(scope.shared).toBe(false);
    expect(scope.churchIds).toEqual([CHURCH_A.churchId]);
  });

  it("spans one church when it has no organization", async () => {
    await addChurch(LONE);

    const scope = await readScope(LONE.churchId, "membership");
    expect(scope.churchIds).toEqual([LONE.churchId]);
    expect(scope.shared).toBe(false);
  });

  it("stops at a parent restriction stored in the policy table", async () => {
    await addOrganization("org_one", "centralized");
    await addChurch(CHURCH_A);
    await addChurch(CHURCH_B);
    await addPolicy("org_one", null, "member_registry", "restricted");

    const scope = await readScope(CHURCH_A.churchId, "membership");
    expect(scope.shared).toBe(false);
    expect(scope.reason).toContain("closed this subject");
  });

  it("honours a unit that restricted itself", async () => {
    await addOrganization("org_one", "centralized");
    await addChurch(CHURCH_A);
    await addChurch(CHURCH_B);
    await addPolicy("org_one", CHURCH_B.churchId, "member_registry", "restricted");

    const scope = await readScope(CHURCH_A.churchId, "membership");
    expect(scope.shared).toBe(false);
    expect(scope.churchNames).toEqual(["Alpha"]);
  });

  it("never spans an organization's churches for another subject it closed", async () => {
    await addOrganization("org_one", "centralized");
    await addChurch(CHURCH_A);
    await addChurch(CHURCH_B);
    // Finance is closed; membership is untouched, so the calendar still shares.
    await addPolicy("org_one", null, "finance", "restricted");

    const membership = await readScope(CHURCH_A.churchId, "membership");
    expect(membership.shared).toBe(true);

    const finance = await readScope(CHURCH_A.churchId, "finance");
    expect(finance.shared).toBe(false);
  });

  it("says so plainly when the church does not exist", async () => {
    const scope = await readScope("cch_missing", "membership");
    expect(scope.churchIds).toEqual([]);
    expect(scope.reason).toBe("That church does not exist");
  });
});
