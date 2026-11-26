// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  coveredReachLabel,
  delegationLevels,
  delegationScopeSentence,
  delegationVerdict,
  grantableLevels,
  isDelegationLevel,
} from "@/features/organization/delegation-directory";
import {
  grantDelegatedSeat,
  placeCoverage,
} from "@/features/organization/organization.server";

// Handing a colleague a seat.
//
// The governance doc's security rule is the one thing these tests exist for: a
// leader may delegate only what they already administer, and never to
// themselves. The rung a seat covers is read from the database, so a district
// seat always means the churches that sit in it today.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const MOTHER = "cch_mother_01";
const DAUGHTER = "cch_daughter_02";
const OUTSIDER = "cch_outsider_03";
const DISTRICT = "dst_01";
const OTHER_DISTRICT = "dst_02";
const REGION = "rgn_01";
const OTHER_REGION = "rgn_02";

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_members", schema.churchMembers],
  ["regions", schema.regions],
  ["districts", schema.districts],
  ["organizational_memberships", schema.organizationalMemberships],
  ["platform_users", schema.platformUsers],
  ["audit_logs", schema.auditLogs],
];

let client: Client;

async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{
    name: string;
    dataType: string;
  }>;
  const definitions = columns.map((column) => {
    const type =
      column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function insert(sql: string, args: Array<string | number | null>) {
  await client.execute({ sql, args });
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);

  await insert("INSERT INTO regions (id, name, status) VALUES (?, ?, ?)", [REGION, "Region I", "active"]);
  await insert("INSERT INTO regions (id, name, status) VALUES (?, ?, ?)", [
    OTHER_REGION,
    "Region II",
    "active",
  ]);
  await insert("INSERT INTO districts (id, region_id, name, status) VALUES (?, ?, ?, ?)", [
    DISTRICT,
    REGION,
    "District I",
    "active",
  ]);
  await insert("INSERT INTO districts (id, region_id, name, status) VALUES (?, ?, ?, ?)", [
    OTHER_DISTRICT,
    OTHER_REGION,
    "District II",
    "active",
  ]);

  // Two churches in District I, one in District II.
  for (const [id, name, slug, districtId] of [
    [MOTHER, "Grace Mother Church", "grace", DISTRICT],
    [DAUGHTER, "Grace Daughter Church", "grace-daughter", DISTRICT],
    [OUTSIDER, "Far Fellowship", "far", OTHER_DISTRICT],
  ] as const) {
    await insert(
      "INSERT INTO churches (id, name, slug, status, district_id) VALUES (?, ?, ?, ?, ?)",
      [id, name, slug, "active", districtId],
    );
  }

  for (const [id, email, role] of [
    ["plt_01", "owner@example.test", "owner"],
    ["plt_02", "leader@example.test", "admin"],
    ["plt_03", "colleague@example.test", "helper"],
  ] as const) {
    await insert(
      "INSERT INTO platform_users (id, workos_user_id, email, full_name, platform_role, status) VALUES (?, ?, ?, ?, ?, ?)",
      [id, id, email, email, role, "active"],
    );
  }
});

afterEach(async () => {
  await client.close();
  vi.clearAllMocks();
});

/** Give one staff member a live seat at the given rung. */
async function giveSeat(input: {
  staffId: string;
  level: string;
  regionId?: string | null;
  districtId?: string | null;
  churchId?: string | null;
}) {
  await insert(
    "INSERT INTO organizational_memberships (id, staff_id, level, region_id, district_id, church_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      `orm_${input.staffId}_${input.level}_${input.districtId ?? input.churchId ?? "all"}`,
      input.staffId,
      input.level,
      input.regionId ?? null,
      input.districtId ?? null,
      input.churchId ?? null,
      "active",
    ],
  );
}

describe("delegationLevels", () => {
  it("offers only the two rungs a leader can hand over", () => {
    expect(delegationLevels).toEqual(["church", "district"]);
  });

  it("refuses a rung it does not know", () => {
    expect(isDelegationLevel("church")).toBe(true);
    expect(isDelegationLevel("district")).toBe(true);
    expect(isDelegationLevel("region")).toBe(false);
    expect(isDelegationLevel("platform")).toBe(false);
    expect(isDelegationLevel("")).toBe(false);
  });
});

describe("grantableLevels", () => {
  it("offers nothing to a person holding no seat", () => {
    expect(grantableLevels(null)).toEqual([]);
  });

  it("lets a church seat pass on only a church seat", () => {
    expect(grantableLevels("church")).toEqual(["church"]);
  });

  it("lets a district seat pass on a church or a district", () => {
    expect(grantableLevels("district")).toEqual(["church", "district"]);
  });

  it("lets a region seat and a platform seat pass on both rungs", () => {
    expect(grantableLevels("region")).toEqual(["church", "district"]);
    expect(grantableLevels("platform")).toEqual(["church", "district"]);
  });
});

describe("delegationVerdict", () => {
  const base = {
    level: "church" as const,
    coveredChurchIds: [MOTHER],
    circleChurchIds: [MOTHER, DAUGHTER],
    targetStaffId: "plt_03",
    actorStaffId: "plt_02",
  };

  it("refuses an account that holds no seat", () => {
    const verdict = delegationVerdict({ ...base, actorLevel: null });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("does not hold a seat");
  });

  it("refuses a seat granted to the asking person themselves", () => {
    const verdict = delegationVerdict({ ...base, actorLevel: "district", targetStaffId: "plt_02" });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("cannot be granted to yourself");
  });

  it("refuses a place that covers no church", () => {
    const verdict = delegationVerdict({ ...base, actorLevel: "district", coveredChurchIds: [] });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("nothing to delegate");
  });

  it("refuses a place reaching a church outside the leader's own organization", () => {
    const verdict = delegationVerdict({
      ...base,
      actorLevel: "district",
      coveredChurchIds: [OUTSIDER],
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toContain("outside your own organization");
    }
  });

  it("refuses a church-level leader handing out a district", () => {
    const verdict = delegationVerdict({
      ...base,
      actorLevel: "church",
      level: "district",
      coveredChurchIds: [MOTHER, DAUGHTER],
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("only be passed on as a church seat");
  });

  it("allows a district seat covering only churches inside the leader's circle", () => {
    const verdict = delegationVerdict({
      ...base,
      actorLevel: "district",
      level: "district",
      coveredChurchIds: [MOTHER, DAUGHTER],
      circleChurchIds: [MOTHER, DAUGHTER],
    });
    expect(verdict.ok).toBe(true);
  });

  it("allows a leader with every church in reach to delegate anywhere", () => {
    const verdict = delegationVerdict({
      ...base,
      actorLevel: "region",
      level: "district",
      coveredChurchIds: [OUTSIDER],
      circleChurchIds: null,
    });
    expect(verdict.ok).toBe(true);
  });
});

describe("labels", () => {
  it("counts a seat's reach in plain words", () => {
    expect(coveredReachLabel([])).toBe("No churches yet");
    expect(coveredReachLabel([MOTHER])).toBe("Reaches 1 church");
    expect(coveredReachLabel([MOTHER, DAUGHTER])).toBe("Reaches 2 churches");
  });

  it("describes a district seat by the churches it covers", () => {
    expect(delegationScopeSentence({ level: "district", placeName: "District I" })).toBe(
      "District I holds no churches yet",
    );
    expect(
      delegationScopeSentence({
        level: "district",
        placeName: "District I",
        coveredChurchNames: ["Grace Mother Church"],
      }),
    ).toBe("District I covers Grace Mother Church");
    expect(
      delegationScopeSentence({
        level: "district",
        placeName: "District I",
        coveredChurchNames: ["Grace Mother Church", "Grace Daughter Church"],
      }),
    ).toBe("District I covers 2 churches, including Grace Mother Church");
  });

  it("describes a church seat as one church", () => {
    expect(delegationScopeSentence({ level: "church", placeName: "Grace Mother Church" })).toBe(
      "Grace Mother Church, one church",
    );
  });
});

describe("placeCoverage", () => {
  it("covers exactly the one church named", async () => {
    const coverage = await placeCoverage("church", MOTHER);
    expect(coverage).not.toBeNull();
    expect(coverage?.churchIds).toEqual([MOTHER]);
    expect(coverage?.churchNames).toEqual(["Grace Mother Church"]);
  });

  it("covers the churches sitting in a district, not the ones next door", async () => {
    const coverage = await placeCoverage("district", DISTRICT);
    // Sorted by name, so the daughter church comes first alphabetically.
    expect(coverage?.churchIds).toEqual([DAUGHTER, MOTHER]);
    expect(coverage?.churchIds).not.toContain(OUTSIDER);
  });

  it("reports nothing for a place that does not exist", async () => {
    expect(await placeCoverage("church", "cch_missing")).toBeNull();
    expect(await placeCoverage("district", "dst_missing")).toBeNull();
  });
});

describe("grantDelegatedSeat", () => {
  it("refuses when the asking leader reaches only one church and the seat covers more", async () => {
    await giveSeat({ staffId: "plt_02", level: "church", churchId: MOTHER });
    const result = await grantDelegatedSeat({
      actorStaffId: "plt_02",
      targetStaffId: "plt_03",
      level: "district",
      placeId: DISTRICT,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("only be passed on as a church seat");
  });

  it("refuses when the place reaches a church outside the leader's organization", async () => {
    await giveSeat({ staffId: "plt_02", level: "district", districtId: DISTRICT });
    const result = await grantDelegatedSeat({
      actorStaffId: "plt_02",
      targetStaffId: "plt_03",
      level: "district",
      placeId: OTHER_DISTRICT,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("outside your own organization");
  });

  it("writes the seat when it stays inside the leader's own organization", async () => {
    await giveSeat({ staffId: "plt_02", level: "district", districtId: DISTRICT });
    const result = await grantDelegatedSeat({
      actorStaffId: "plt_02",
      targetStaffId: "plt_03",
      level: "church",
      placeId: DAUGHTER,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.placeName).toBe("Grace Daughter Church");

    const rows = await client.execute({
      sql: "SELECT staff_id, level, church_id, status FROM organizational_memberships WHERE staff_id = ?",
      args: ["plt_03"],
    });
    const saved = rows.rows as unknown as Array<Record<string, unknown>>;
    expect(saved).toHaveLength(1);
    expect(saved[0]?.["staff_id"]).toBe("plt_03");
    expect(saved[0]?.["level"]).toBe("church");
    expect(saved[0]?.["church_id"]).toBe(DAUGHTER);
  });

  it("grants nothing to the asking person themselves", async () => {
    await giveSeat({ staffId: "plt_02", level: "district", districtId: DISTRICT });
    const result = await grantDelegatedSeat({
      actorStaffId: "plt_02",
      targetStaffId: "plt_02",
      level: "church",
      placeId: MOTHER,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("cannot be granted to yourself");
  });
});
