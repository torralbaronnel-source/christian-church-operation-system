// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { runWithRequest } from "../../worker/runtime-shim";
import { apiApp } from "@/api/app";
import {
  canSeeChurch,
  hierarchyRecordAccess,
  orgScopeVerdict,
  relationshipVerdict,
  type RelationshipLink,
} from "@/features/organization/organization-directory";
import {
  createChurchRelationship,
  createDistrict,
  createRegion,
  endChurchRelationship,
  listChurchRelationships,
  listOrganizationalSeats,
  saveOrganizationalSeat,
  setChurchDistrict,
  staffReach,
} from "@/features/organization/organization.server";

// Region → District → Church, and the bonds between churches.
//
// The architecture's three promises are what these tests hold:
//   1. grouping never moves data — a church keeps every member when it changes
//      district, and can sit in no district at all;
//   2. a relationship never deletes a church, and cannot run in a circle;
//   3. a leader's reach over *places* is never reach over *records* inside one.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const MOTHER = "cch_mother_01";
const DAUGHTER = "cch_daughter_02";
const FAR = "cch_far_03";

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_members", schema.churchMembers],
  ["regions", schema.regions],
  ["districts", schema.districts],
  ["church_relationships", schema.churchRelationships],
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

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);

  for (const [id, name, slug] of [
    [MOTHER, "Grace Mother Church", "grace"],
    [DAUGHTER, "Grace Daughter Church", "grace-daughter"],
    [FAR, "Far Fellowship", "far"],
  ] as const) {
    await insert("INSERT INTO churches (id, name, slug, status) VALUES (?, ?, ?, ?)", [
      id,
      name,
      slug,
      "active",
    ]);
  }
  await insert(
    "INSERT INTO platform_users (id, workos_user_id, email, full_name, platform_role, status) VALUES (?, ?, ?, ?, ?, ?)",
    ["plt_01", "user_01", "owner@example.test", "Platform Owner", "owner", "active"],
  );
  // A member of the mother church, to prove grouping never moves records.
  await insert(
    "INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status) VALUES (?, ?, ?, ?, ?, ?)",
    ["mem_01", MOTHER, "CCOS-2026-00001", "Joyful", "Papilla", "active"],
  );
});

afterEach(async () => {
  await client.close();
  vi.clearAllMocks();
});

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`expected success: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

const link = (
  parentChurchId: string,
  childChurchId: string,
  type: RelationshipLink["type"],
): RelationshipLink => ({ parentChurchId, childChurchId, type });

describe("the rules for a relationship between two churches", () => {
  it("records a mother and daughter once", () => {
    expect(
      relationshipVerdict({
        parentChurchId: MOTHER,
        childChurchId: DAUGHTER,
        type: "mother-daughter",
        existing: [],
      }).ok,
    ).toBe(true);
  });

  it("refuses a church related to itself", () => {
    const verdict = relationshipVerdict({
      parentChurchId: MOTHER,
      childChurchId: MOTHER,
      type: "mother-daughter",
      existing: [],
    });
    expect(verdict).toEqual({ ok: false, reason: "A church cannot be related to itself." });
  });

  it("refuses the reverse of a mother and daughter", () => {
    const verdict = relationshipVerdict({
      parentChurchId: DAUGHTER,
      childChurchId: MOTHER,
      type: "mother-daughter",
      existing: [link(MOTHER, DAUGHTER, "mother-daughter")],
    });
    expect(verdict).toEqual({ ok: false, reason: "That would make the relationship run in a circle." });
  });

  it("catches a circle that runs through a third church", () => {
    // Grace mothers a daughter, the daughter plants a work, and the work must not
    // then become Grace's mother — that is a circle, not a family tree.
    const verdict = relationshipVerdict({
      parentChurchId: FAR,
      childChurchId: MOTHER,
      type: "mother-daughter",
      existing: [link(MOTHER, DAUGHTER, "mother-daughter"), link(DAUGHTER, FAR, "church-plant")],
    });
    expect(verdict).toEqual({ ok: false, reason: "That would make the relationship run in a circle." });
  });

  it("refuses the same bond twice", () => {
    const verdict = relationshipVerdict({
      parentChurchId: MOTHER,
      childChurchId: DAUGHTER,
      type: "church-plant",
      existing: [link(MOTHER, DAUGHTER, "church-plant")],
    });
    expect(verdict).toEqual({ ok: false, reason: "That relationship is already recorded." });
  });

  it("refuses a partnership written from the other end", () => {
    const verdict = relationshipVerdict({
      parentChurchId: DAUGHTER,
      childChurchId: MOTHER,
      type: "partner",
      existing: [link(MOTHER, DAUGHTER, "partner")],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? "" : verdict.reason).toMatch(/other end/);
  });

  it("allows two different bonds between the same pair", () => {
    expect(
      relationshipVerdict({
        parentChurchId: MOTHER,
        childChurchId: DAUGHTER,
        type: "partner",
        existing: [link(MOTHER, DAUGHTER, "mother-daughter")],
      }).ok,
    ).toBe(true);
  });
});

describe("what a hierarchy seat reaches", () => {
  it("keeps a platform seat global", () => {
    expect(canSeeChurch({ level: "platform" }, { churchId: MOTHER })).toBe(true);
  });

  it("limits a region seat to churches whose district is in that region", () => {
    const scope = { level: "region" as const, regionId: "rgn_north" };
    expect(canSeeChurch(scope, { churchId: MOTHER, districtId: "dst_1", regionId: "rgn_north" })).toBe(true);
    expect(canSeeChurch(scope, { churchId: FAR, districtId: "dst_9", regionId: "rgn_south" })).toBe(false);
    // A church with no district belongs to no region yet, so no regional seat reaches it.
    expect(canSeeChurch(scope, { churchId: FAR, districtId: null, regionId: null })).toBe(false);
  });

  it("limits a district seat to its own district", () => {
    const scope = { level: "district" as const, districtId: "dst_1" };
    expect(canSeeChurch(scope, { churchId: MOTHER, districtId: "dst_1" })).toBe(true);
    expect(canSeeChurch(scope, { churchId: FAR, districtId: "dst_2" })).toBe(false);
  });

  it("limits a church seat to that one church", () => {
    const scope = { level: "church" as const, churchId: MOTHER };
    expect(canSeeChurch(scope, { churchId: MOTHER })).toBe(true);
    expect(canSeeChurch(scope, { churchId: DAUGHTER })).toBe(false);
  });

  it("denies an empty seat rather than reading it as everything", () => {
    expect(canSeeChurch(null, { churchId: MOTHER })).toBe(false);
    expect(canSeeChurch({ level: "region" }, { churchId: MOTHER, regionId: "rgn_north" })).toBe(false);
  });

  it("never turns oversight of a place into access to its records", () => {
    expect(hierarchyRecordAccess({ level: "platform" }, MOTHER)).toBe("denied");
    expect(hierarchyRecordAccess({ level: "region", regionId: "rgn_north" }, MOTHER)).toBe("denied");
    expect(hierarchyRecordAccess({ level: "district", districtId: "dst_1" }, MOTHER)).toBe("denied");
    expect(hierarchyRecordAccess({ level: "church", churchId: MOTHER }, MOTHER)).toBe("church-permissions");
    expect(hierarchyRecordAccess({ level: "church", churchId: DAUGHTER }, MOTHER)).toBe("denied");
  });

  it("refuses a seat that points at the wrong rung", () => {
    expect(orgScopeVerdict({ level: "region", districtId: "dst_1" })).toEqual({
      ok: false,
      reason: "That place does not match the level of this seat.",
    });
    expect(orgScopeVerdict({ level: "district", districtId: "dst_1", churchId: MOTHER })).toEqual({
      ok: false,
      reason: "A seat covers one place at a time.",
    });
    expect(orgScopeVerdict({ level: "region" })).toEqual({
      ok: false,
      reason: "Choose which place this seat covers.",
    });
    expect(orgScopeVerdict({ level: "platform" }).ok).toBe(true);
  });
});

describe("grouping churches without touching their records", () => {
  it("places a church in a district and leaves its members alone", async () => {
    const region = await createRegion({ name: "Region North", countryCode: "PH" });
    const district = await createDistrict({ regionId: region.id, name: "District 1" });

    await setChurchDistrict({ churchId: MOTHER, districtId: district.id });

    const placed = await rows(`SELECT district_id FROM churches WHERE id = '${MOTHER}'`);
    expect(placed[0]?.["district_id"]).toBe(district.id);
    const members = await rows(`SELECT COUNT(*) AS n FROM church_members WHERE church_id = '${MOTHER}'`);
    expect(Number(members[0]?.["n"])).toBe(1);
  });

  it("clears a district without removing the church", async () => {
    const region = await createRegion({ name: "Region South" });
    const district = await createDistrict({ regionId: region.id, name: "District 9" });
    await setChurchDistrict({ churchId: FAR, districtId: district.id });

    await setChurchDistrict({ churchId: FAR, districtId: null });

    const churches = await rows(`SELECT id, district_id FROM churches WHERE id = '${FAR}'`);
    expect(churches).toHaveLength(1);
    expect(churches[0]?.["district_id"]).toBeNull();
  });

  it("refuses a region name already taken, and a district repeated inside one region", async () => {
    const region = await createRegion({ name: "Region North" });
    await expect(createRegion({ name: "Region North" })).rejects.toThrow(/already exists/);

    await createDistrict({ regionId: region.id, name: "District 1" });
    await expect(createDistrict({ regionId: region.id, name: "District 1" })).rejects.toThrow(
      /already exists/,
    );

    // The same district name in another region is a different place, so it stands.
    const other = await createRegion({ name: "Region South" });
    await expect(createDistrict({ regionId: other.id, name: "District 1" })).resolves.toBeTruthy();
  });

  it("refuses a district that does not exist", async () => {
    await expect(setChurchDistrict({ churchId: MOTHER, districtId: "dst_missing" })).rejects.toThrow(
      /not found/,
    );
  });
});

describe("recording and ending a relationship", () => {
  it("records one, then refuses a circle through it", async () => {
    ok(await createChurchRelationship({ parentChurchId: MOTHER, childChurchId: DAUGHTER, type: "mother-daughter" }));
    const refused = await createChurchRelationship({
      parentChurchId: DAUGHTER,
      childChurchId: MOTHER,
      type: "mother-daughter",
    });
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.reason).toMatch(/circle/);
  });

  it("refuses an unknown kind of relationship", async () => {
    const refused = await createChurchRelationship({
      parentChurchId: MOTHER,
      childChurchId: DAUGHTER,
      type: "best-friends",
    });
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.reason).toMatch(/Choose one of/);
  });

  it("refuses a church that does not exist", async () => {
    const refused = await createChurchRelationship({
      parentChurchId: MOTHER,
      childChurchId: "cch_missing",
      type: "partner",
    });
    expect(refused.ok ? "" : refused.reason).toBe("One of those churches was not found.");
  });

  it("ends a relationship without deleting either church", async () => {
    const created = ok(
      await createChurchRelationship({ parentChurchId: MOTHER, childChurchId: DAUGHTER, type: "partner" }),
    );
    await endChurchRelationship({ id: created.id });

    const listed = await listChurchRelationships();
    expect(listed.find((row) => row.id === created.id)?.status).toBe("ended");

    const churches = await rows("SELECT id FROM churches ORDER BY id");
    expect(churches.map((row) => row["id"])).toEqual([DAUGHTER, FAR, MOTHER].sort());
  });

  it("does not count an ended bond when checking a circle", async () => {
    const created = ok(
      await createChurchRelationship({ parentChurchId: MOTHER, childChurchId: DAUGHTER, type: "mother-daughter" }),
    );
    await endChurchRelationship({ id: created.id });

    const allowed = await createChurchRelationship({
      parentChurchId: DAUGHTER,
      childChurchId: MOTHER,
      type: "mother-daughter",
    });
    expect(allowed.ok).toBe(true);
  });
});

describe("a staff member's reach over places", () => {
  it("stays global with no seat, and narrows to one region with a seat", async () => {
    const globalReach = await staffReach("plt_01");
    expect(globalReach.seats).toEqual([]);
    expect(globalReach.visibleChurchIds).toHaveLength(3);

    const region = await createRegion({ name: "Region North" });
    const district = await createDistrict({ regionId: region.id, name: "District 1" });
    await setChurchDistrict({ churchId: MOTHER, districtId: district.id });

    const saved = await saveOrganizationalSeat({
      staffId: "plt_01",
      level: "region",
      regionId: region.id,
    });
    expect(saved.ok).toBe(true);

    const narrowed = await staffReach("plt_01");
    expect(narrowed.seats).toHaveLength(1);
    expect(narrowed.visibleChurchIds).toEqual([MOTHER]);
  });

  it("refuses a seat pointing at a place that does not exist, or the wrong rung", async () => {
    const missing = await saveOrganizationalSeat({
      staffId: "plt_01",
      level: "region",
      regionId: "rgn_missing",
    });
    expect(missing.ok ? "" : missing.reason).toBe("That region was not found.");

    const wrong = await saveOrganizationalSeat({
      staffId: "plt_01",
      level: "region",
      districtId: "dst_1",
    });
    expect(wrong.ok ? "" : wrong.reason).toBe("That place does not match the level of this seat.");
  });

  it("grants the same place once, not twice", async () => {
    const region = await createRegion({ name: "Region North" });
    const first = await saveOrganizationalSeat({ staffId: "plt_01", level: "region", regionId: region.id });
    const second = await saveOrganizationalSeat({ staffId: "plt_01", level: "region", regionId: region.id });

    expect(first.ok && second.ok && first.id === second.id).toBe(true);
    const seats = await listOrganizationalSeats();
    expect(seats).toHaveLength(1);
  });
});

describe("the hierarchy endpoints refuse a stranger", () => {
  const post = async (path: string, body: unknown = {}) => {
    const request = new Request(`http://localhost/api/platform/organization/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify(body),
    });
    return runWithRequest(request, () => apiApp.fetch(request));
  };

  it("answers 401 for every route without a staff session", async () => {
    for (const path of ["hierarchy", "relationships", "seats", "reach"]) {
      const response = await post(path);
      expect(response.status, path).toBe(401);
      expect(((await response.json()) as { error: string }).error).toBe(
        "Sign in to the developer console first.",
      );
    }
  });

  it("answers 401 before it validates the body of a write", async () => {
    const response = await post("region/create", { name: "" });
    expect(response.status).toBe(401);
  });
});
