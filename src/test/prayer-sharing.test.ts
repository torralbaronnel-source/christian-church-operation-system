import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { listPrayerTab, prayForRequest, recordPraiseReport, setPrayerApproval } from "@/features/prayer/prayer.server";
import { policyKeyForResource } from "@/features/permissions/organization-access.server";
import { policyKeys } from "@/features/organization/organization-directory";
import { sharedScope } from "@/features/organization/shared-scope";

// Whether an organization reads its churches' prayer requests together.
//
// Two churches under one organization, each with a request on every wall. The
// public wall is the one an agreement may open; the warriors wall and the
// pastors' vault stay with the church they were told to, whatever the
// organization agreed about the wall. Both halves are pinned here, because
// "shared" that quietly included a pastoral confidence would be a defect, not a
// feature.

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["organizations", schema.organizations],
  ["organizational_policies", schema.organizationalPolicies],
  ["prayer_requests", schema.prayerRequests],
  ["prayer_interactions", schema.prayerInteractions],
  ["people", schema.people],
];

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/email.server", () => ({
  emailConfigured: () => false,
  sendTransactionalEmail: vi.fn(async () => {}),
}));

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

/** One request on a named wall, for the church it was told to. */
async function seedRequest(input: {
  id: string;
  churchId: string;
  tier: "public" | "intercessory" | "pastoral";
  title: string;
  approved?: boolean;
}) {
  await insert(
    `INSERT INTO prayer_requests (id, church_id, requester_name, is_anonymous, submission_source, title, description, category, confidentiality, urgency, status, is_approved, prayer_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.churchId,
      "Joyful Papilla",
      0,
      "portal",
      input.title,
      "Please pray with us about this.",
      "general",
      input.tier,
      "normal",
      "active",
      input.approved === false ? 0 : 1,
      0,
      "2026-12-19 08:00:00",
      "2026-12-19 08:00:00",
    ],
  );
}

/**
 * Two churches in one organization, and a third outside it.
 *
 * `governance` and `policyState` are the two knobs the tests turn, so one file
 * proves the opened case and the closed ones against the same seed.
 */
async function seed(governance = "centralized", policyState: string | null = "customized") {
  for (const [id, slug, name, org] of [
    ["cch_tb", "tb", "The Blessed Church", "org_jcfbc"],
    ["cch_yes", "yes", "Yes Team", "org_jcfbc"],
    ["cch_far", "far", "Faraway Chapel", "org_other"],
  ]) {
    await insert(`INSERT INTO churches (id, slug, name, status, organization_id) VALUES (?, ?, ?, ?, ?)`, [
      id!,
      slug!,
      name!,
      "active",
      org!,
    ]);
  }
  for (const [id, name, slug] of [
    ["org_jcfbc", "JCFBC", "jcfbc"],
    ["org_other", "Another Work", "another-work"],
  ]) {
    await insert(`INSERT INTO organizations (id, name, slug, governance) VALUES (?, ?, ?, ?)`, [
      id!,
      name!,
      slug!,
      id === "org_jcfbc" ? governance : "centralized",
    ]);
  }
  if (policyState) {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state) VALUES (?, ?, ?, ?, ?)`,
      ["pol_prayer", "org_jcfbc", null, "prayer", policyState],
    );
  }

  // Every wall on both churches, so a read that leaks a wall has something to leak.
  await seedRequest({ id: "prq_tb_public", churchId: "cch_tb", tier: "public", title: "Mother church need" });
  await seedRequest({ id: "prq_yes_public", churchId: "cch_yes", tier: "public", title: "Daughter church need" });
  await seedRequest({ id: "prq_yes_hidden", churchId: "cch_yes", tier: "public", title: "Held for review", approved: false });
  await seedRequest({ id: "prq_tb_warriors", churchId: "cch_tb", tier: "intercessory", title: "Mother warriors need" });
  await seedRequest({ id: "prq_yes_warriors", churchId: "cch_yes", tier: "intercessory", title: "Daughter warriors need" });
  await seedRequest({ id: "prq_tb_vault", churchId: "cch_tb", tier: "pastoral", title: "Mother vault need" });
  await seedRequest({ id: "prq_yes_vault", churchId: "cch_yes", tier: "pastoral", title: "Daughter vault need" });
  await seedRequest({ id: "prq_far_public", churchId: "cch_far", tier: "public", title: "Stranger need" });
}

beforeEach(async () => {
  vi.clearAllMocks();
  client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);
  vi.mocked(getActivityDb).mockResolvedValue(db as never);
  for (const [name, table] of TABLES) await createTable(name, table);
});

async function ids(churchId: string, tab: "public" | "intercessory" | "pastors", canModerate = false) {
  const result = await listPrayerTab(churchId, tab, { canModerate });
  expect(result.ok).toBe(true);
  if (!result.ok) return [];
  return result.data.map((row) => row.id).sort();
}

describe("prayer joins the agreement catalogue", () => {
  it("names prayer as a subject a church can share", () => {
    expect(policyKeys).toContain("prayer");
  });

  it("maps the wall to that subject, and the two private walls to nothing", () => {
    expect(policyKeyForResource("prayer")).toBe("prayer");
    // The warriors wall and the pastors' vault are per church by design, so an
    // agreement about the wall must never carry them across.
    expect(policyKeyForResource("prayer.intercessory")).toBeNull();
    expect(policyKeyForResource("prayer.pastoral")).toBeNull();
  });

  it("opens a centralized organization and keeps an independent one alone", () => {
    const churches = [
      { churchId: "cch_tb", name: "The Blessed Church", slug: "tb", organizationId: "org_1" },
      { churchId: "cch_yes", name: "Yes Team", slug: "yes", organizationId: "org_1" },
    ];
    // A centralized network reads as one register, which is what makes this
    // shared without every church having to tick something.
    expect(sharedScope({ churchId: "cch_tb", governance: "centralized", organizationId: "org_1", churches }).shared).toBe(true);
    expect(sharedScope({ churchId: "cch_tb", governance: "independent", organizationId: "org_1", churches }).shared).toBe(false);
    expect(
      sharedScope({ churchId: "cch_tb", governance: "centralized", organizationId: "org_1", churches, parentRestricted: true })
        .shared,
    ).toBe(false);
  });
});

describe("the public wall is read together", () => {
  beforeEach(async () => {
    await seed();
  });

  it("shows the daughter's request on the mother's wall, named with the church it came from", async () => {
    const result = await listPrayerTab("cch_tb", "public");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const row = result.data.find((entry) => entry.id === "prq_yes_public");
    expect(row).toBeDefined();
    // The tag is what stops two "Joyful Papilla" reading as one person.
    expect(row?.churchName).toBe("Yes Team");
    // The mother's own row carries no tag when only one church holds it… but here
    // the list is shared, so both are named.
    const own = result.data.find((entry) => entry.id === "prq_tb_public");
    expect(own?.churchName).toBe("The Blessed Church");
  });

  it("does not reach a church outside the organization", async () => {
    expect(await ids("cch_tb", "public")).not.toContain("prq_far_public");
  });

  it("keeps a quarantined request off the wall for a reader who cannot moderate", async () => {
    expect(await ids("cch_tb", "public")).not.toContain("prq_yes_hidden");
    // A moderator sees it so it can be reviewed, which is the reason it is held.
    expect(await ids("cch_tb", "public", true)).toContain("prq_yes_hidden");
  });

  it("reads nothing of a sister church's when the organization has closed it", async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client, { schema });
    vi.mocked(getDb).mockResolvedValue(db as never);
    for (const [name, table] of TABLES) await createTable(name, table);
    await seed("centralized", "restricted");

    expect(await ids("cch_tb", "public")).toEqual(["prq_tb_public"]);
  });

  it("reads nothing of a sister church's in a federation that never opted in", async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client, { schema });
    vi.mocked(getDb).mockResolvedValue(db as never);
    for (const [name, table] of TABLES) await createTable(name, table);
    await seed("federated", null);

    expect(await ids("cch_tb", "public")).toEqual(["prq_tb_public"]);
  });
});

describe("the warriors wall and the pastors' vault stay with their church", () => {
  beforeEach(async () => {
    await seed();
  });

  it("never puts a sister church's warriors requests on the open church's wall", async () => {
    expect(await ids("cch_tb", "intercessory")).toEqual(["prq_tb_warriors"]);
  });

  it("never puts a sister church's pastoral requests in the open church's vault", async () => {
    expect(await ids("cch_tb", "pastors")).toEqual(["prq_tb_vault"]);
  });

  it("refuses to let the open church act on a sister church's pastoral request", async () => {
    // The row exists, but not for this church: an agreement about the wall cannot
    // open the vault, so the answer is the same as for a request that is not there.
    const praised = await recordPraiseReport("cch_tb", "prq_yes_vault", "Answered in a way we can see.");
    expect(praised.ok).toBe(false);

    const prayed = await prayForRequest("cch_tb", "prq_yes_vault", { personId: "per_x" });
    expect(prayed.ok).toBe(false);

    const approved = await setPrayerApproval("cch_tb", "prq_yes_vault", false);
    expect(approved.ok).toBe(false);
  });
});

describe("the open church may act on a shared public request", () => {
  beforeEach(async () => {
    await seed();
  });

  it("records a prayer for the church the request belongs to", async () => {
    const result = await prayForRequest("cch_tb", "prq_yes_public", { personId: "per_mothership" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.prayerCount).toBe(1);

    const rows = await client.execute(`SELECT church_id FROM prayer_interactions`);
    // Filed under Yes Team, so its own count and its own audit stay right.
    expect(rows.rows[0]?.["church_id"]).toBe("cch_yes");
    const counted = await client.execute(`SELECT prayer_count FROM prayer_requests WHERE id = 'prq_yes_public'`);
    expect(Number(counted.rows[0]?.["prayer_count"])).toBe(1);
  });

  it("lets the mother church let a daughter's held request onto the wall", async () => {
    const result = await setPrayerApproval("cch_tb", "prq_yes_hidden", true);
    expect(result.ok).toBe(true);

    const row = await client.execute(`SELECT is_approved FROM prayer_requests WHERE id = 'prq_yes_hidden'`);
    expect(Number(row.rows[0]?.["is_approved"])).toBe(1);
  });

  it("lets the mother church mark a daughter's request answered", async () => {
    const result = await recordPraiseReport("cch_tb", "prq_yes_public", "God answered on the Thursday.");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe("answered");

    const row = await client.execute(`SELECT status FROM prayer_requests WHERE id = 'prq_yes_public'`);
    expect(row.rows[0]?.["status"]).toBe("answered");
  });

  it("still refuses a request that belongs to no church in reach", async () => {
    const result = await prayForRequest("cch_tb", "prq_far_public", { personId: "per_x" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("not found");
  });
});
