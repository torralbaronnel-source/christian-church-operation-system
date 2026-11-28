import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { destinationChurches, requestTransfer } from "@/features/transfers/transfers.server";
import {
  destinationRuleError,
  inSameDistrict,
  noDestinationMessage,
} from "@/features/transfers/transfers-directory";

// Who may start a member transfer.
//
// The live defect this was written against: a roll merge rewrote each member's
// church_id, so YES TEAM's own people stood on JCFBCHURCH's roll. YES TEAM could
// no longer start a transfer for them ("not in this church"), and the mother
// church could not send them anywhere either. A member belongs to the church that
// holds her row; a mother church may act on her daughter's people, but the request
// is still the daughter's to clear.

const MOTHER = { id: "cch_tb", slug: "tb", name: "JCFBCHURCH" };
const DAUGHTER = { id: "cch_yes", slug: "yes", name: "YES TEAM" };
const SISTER = { id: "cch_grace", slug: "grace", name: "Grace Chapel" };
const STRANGER = { id: "cch_far", slug: "far", name: "Faraway Chapel" };
const CHURCHES = [MOTHER, DAUGHTER, SISTER, STRANGER];

// JCFBCHURCH, YES TEAM and Grace Chapel share District I; Faraway sits in
// District II and answers to nobody here.
const DISTRICT_ONE = { id: "dst_1", name: "District I" };
const DISTRICT_TWO = { id: "dst_2", name: "District II" };
const PLACEMENT: Record<string, string> = {
  [MOTHER.id]: DISTRICT_ONE.id,
  [DAUGHTER.id]: DISTRICT_ONE.id,
  [SISTER.id]: DISTRICT_ONE.id,
  [STRANGER.id]: DISTRICT_TWO.id,
};

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/tenant.server", () => ({
  resolveTenant: vi.fn(async (churchId?: string | null) => {
    const row = CHURCHES.find((church) => church.id === churchId);
    return row ? { church: row } : { notFound: churchId ?? "" };
  }),
  otherChurchMessage: "That record belongs to another church.",
  missingChurchMessage: "Create a church in the platform portal first.",
}));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["districts", schema.districts],
  ["church_relationships", schema.churchRelationships],
  ["church_members", schema.churchMembers],
  ["member_transfers", schema.memberTransfers],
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

const db = () => drizzle(client) as never;

async function seed() {
  for (const district of [DISTRICT_ONE, DISTRICT_TWO]) {
    await client.execute({
      sql: "INSERT INTO districts (id, name, status) VALUES (?, ?, ?)",
      args: [district.id, district.name, "active"],
    });
  }
  for (const church of CHURCHES) {
    await client.execute({
      sql: "INSERT INTO churches (id, slug, name, status, district_id) VALUES (?, ?, ?, ?, ?)",
      args: [church.id, church.slug, church.name, "active", PLACEMENT[church.id] ?? null],
    });
  }
  // jcfbchurch is the mother of yes team; faraway is nobody's mother.
  await client.execute({
    sql: "INSERT INTO church_relationships (id, parent_church_id, child_church_id, status) VALUES (?, ?, ?, ?)",
    args: ["rel_1", MOTHER.id, DAUGHTER.id, "active"],
  });
  for (const [id, churchId, memberNo] of [
    ["mem_yes_001", DAUGHTER.id, "CCOS-2026-00001"],
    ["mem_tb_001", MOTHER.id, "CCOS-2026-00001"],
  ] as const) {
    await client.execute({
      sql: `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, churchId, memberNo, "Joyful", "Papilla", "papillajoyful@gmail.com", "active", "2026-01-01T00:00:00.000Z"],
    });
  }
}

async function transferRows() {
  const rows = await client.execute(
    "SELECT id, church_id, to_church_id, member_id, status FROM member_transfers ORDER BY id",
  );
  return rows.rows;
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(db());
  await seed();
});

afterEach(() => {
  client.close();
  vi.clearAllMocks();
});

describe("who may start a member transfer", () => {
  it("lets the church that holds the member send her to another church", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: SISTER.id },
      "Pastor Joyful",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(true);
    const rows = await transferRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.["church_id"]).toBe(DAUGHTER.id);
    expect(rows[0]?.["to_church_id"]).toBe(SISTER.id);
  });

  it("lets the mother church start it, filed under the daughter who holds her", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: MOTHER.id },
      "Pastor Joyful",
      MOTHER.id,
    );

    expect(result.ok).toBe(true);
    // The daughter holds the request, so only the daughter can clear her.
    const rows = await transferRows();
    expect(rows[0]?.["church_id"]).toBe(DAUGHTER.id);
    expect(rows[0]?.["to_church_id"]).toBe(MOTHER.id);
  });

  it("refuses a church that neither holds the member nor owns her roll", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: SISTER.id },
      "A stranger",
      STRANGER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("YES TEAM");
    expect(await transferRows()).toHaveLength(0);
  });

  it("refuses to send a member to the church she already belongs to", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: DAUGHTER.id },
      "Admin",
      MOTHER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("That person already belongs to that church.");
  });

  it("still answers plainly when the member is not on the platform at all", async () => {
    const result = await requestTransfer(
      { memberId: "mem_gone", toChurchId: SISTER.id },
      "Admin",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("That member is no longer on the platform.");
  });

  it("does not let the mother church claim a stranger's roll", async () => {
    // The faraway church holds someone; the mother is nobody's mother there.
    await client.execute({
      sql: `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: ["mem_far_001", STRANGER.id, "CCOS-2026-00001", "Pedro", "Reyes", "pedro@example.test", "active", "2026-01-01T00:00:00.000Z"],
    });

    const result = await requestTransfer(
      { memberId: "mem_far_001", toChurchId: DAUGHTER.id },
      "Admin",
      MOTHER.id,
    );

    expect(result.ok).toBe(false);
    expect(await transferRows()).toHaveLength(0);
  });
});

// The district line.
//
// A member only moves inside a district: its pastors know each other's people and
// vouch for the family. The live defect this was written against — the receiving
// church list offered EVERY church on the platform, so YES TEAM could send a
// member to Demo Community Church, which sits in a different district.

describe("the district line on a member transfer", () => {
  it("offers only the churches in this church's own district", async () => {
    const list = await destinationChurches(DAUGHTER.id);
    expect(list.map((church) => church.name)).toEqual(["Grace Chapel", "JCFBCHURCH"]);
  });

  it("never offers a church from another district", async () => {
    const list = await destinationChurches(DAUGHTER.id);
    expect(list.map((church) => church.id)).not.toContain(STRANGER.id);
  });

  it("offers nobody when this church has not been placed in a district", async () => {
    await client.execute({
      sql: "UPDATE churches SET district_id = NULL WHERE id = ?",
      args: [DAUGHTER.id],
    });

    expect(await destinationChurches(DAUGHTER.id)).toEqual([]);
  });

  it("refuses a receiving church outside the district, and names the district", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: STRANGER.id },
      "Pastor Joyful",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe(
      "Faraway Chapel is outside YES TEAM's district. A member may only move to a church in the same district (District I).",
    );
    expect(await transferRows()).toHaveLength(0);
  });

  it("refuses even the mother church once she sits in another district", async () => {
    // Ownership is not the district: a mother church may act on her daughter's
    // roll, but that does not move the daughter into the mother's district.
    await client.execute({
      sql: "UPDATE churches SET district_id = ? WHERE id = ?",
      args: [DISTRICT_TWO.id, MOTHER.id],
    });

    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: MOTHER.id },
      "Pastor Joyful",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("outside YES TEAM's district");
    expect(await transferRows()).toHaveLength(0);
  });

  it("refuses every destination when the sending church is in no district", async () => {
    await client.execute({
      sql: "UPDATE churches SET district_id = NULL WHERE id = ?",
      args: [DAUGHTER.id],
    });

    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: SISTER.id },
      "Pastor Joyful",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("not in a district yet");
    expect(await transferRows()).toHaveLength(0);
  });

  it("still accepts a church that shares the district", async () => {
    const result = await requestTransfer(
      { memberId: "mem_yes_001", toChurchId: SISTER.id },
      "Pastor Joyful",
      DAUGHTER.id,
    );

    expect(result.ok).toBe(true);
    expect(await transferRows()).toHaveLength(1);
  });

  it("keeps the wording of the rule in one place", () => {
    expect(inSameDistrict(DISTRICT_ONE.id, DISTRICT_ONE.id)).toBe(true);
    expect(inSameDistrict(DISTRICT_ONE.id, DISTRICT_TWO.id)).toBe(false);
    expect(inSameDistrict(null, DISTRICT_ONE.id)).toBe(false);
    expect(inSameDistrict("", "")).toBe(false);
    expect(inSameDistrict(DISTRICT_ONE.id, null)).toBe(false);

    expect(
      destinationRuleError({
        fromChurchName: "YES TEAM",
        fromDistrictId: DISTRICT_ONE.id,
        toChurchName: "Grace Chapel",
        toDistrictId: DISTRICT_ONE.id,
      }),
    ).toBeUndefined();

    expect(
      destinationRuleError({
        fromChurchName: "YES TEAM",
        fromDistrictName: "District I",
        fromDistrictId: DISTRICT_ONE.id,
        toChurchName: "Faraway Chapel",
        toDistrictId: DISTRICT_TWO.id,
      }),
    ).toContain("(District I)");

    expect(
      destinationRuleError({
        fromChurchName: "Demo",
        fromDistrictId: null,
        toChurchName: "Grace Chapel",
        toDistrictId: DISTRICT_ONE.id,
      }),
    ).toContain("not in a district yet");

    expect(noDestinationMessage).toContain("district");
  });
});
