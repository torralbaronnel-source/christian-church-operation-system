import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { and, getTableColumns, inArray } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { dropFoldedTombstones } from "@/features/membership/membership-directory";
import { foldedTombstoneExclusion } from "@/features/membership/membership.server";

// One member read as two.
//
// The live case: Joyful Papilla is on two rolls. Joining her two records left the
// Yes Team row in place — archived, pointing at the same person — and the roll
// listed both, side by side, as if the church had two of her. The roll is paged
// and counted in SQL, so the rule that hides the copy lives in SQL too; these
// tests run that rule against a real database rather than trusting the wording.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TB = "cch_tbchurch_03";
const YT = "cch_yesteam_03";
const HER = "per_mem_yesteam_001";

type RollSeed = {
  id: string;
  churchId: string;
  memberNo: string;
  identityId: string | null;
  status: string;
};

const roll = (over: Partial<RollSeed> & { id: string; churchId: string }): RollSeed => ({
  memberNo: "CCOS-2026-00001",
  identityId: HER,
  status: "active",
  ...over,
});

describe("the copy a join leaves behind", () => {
  it("is not listed beside the person who is live", () => {
    const rows = dropFoldedTombstones([
      { id: "mem_tbchurch_001", status: "active", globalPersonId: HER },
      { id: "mem_yesteam_001", status: "archived", globalPersonId: HER },
    ]);
    expect(rows.map((row) => row.id)).toEqual(["mem_tbchurch_001"]);
  });

  it("keeps a real archive, because nobody else holds that person", () => {
    const rows = dropFoldedTombstones([
      { id: "mem_a", status: "active", globalPersonId: "per_one" },
      { id: "mem_b", status: "archived", globalPersonId: "per_two" },
    ]);
    expect(rows.map((row) => row.id)).toEqual(["mem_a", "mem_b"]);
  });

  it("keeps both churches when the two records were never joined", () => {
    // Two records, two identities: as far as the platform knows these may be
    // different people, and it must not decide they are one.
    const rows = dropFoldedTombstones([
      { id: "mem_a", status: "active", globalPersonId: "per_one" },
      { id: "mem_b", status: "active", globalPersonId: "per_two" },
    ]);
    expect(rows).toHaveLength(2);
  });

  it("keeps an archived row that carries no person at all", () => {
    const rows = dropFoldedTombstones([{ id: "legacy", status: "archived", globalPersonId: null }]);
    expect(rows).toHaveLength(1);
  });
});

describe("the roll query that hides a folded copy", () => {
  let client: Client;

  async function createRollTable() {
    const columns = Object.values(getTableColumns(schema.churchMembers)) as Array<{
      name: string;
      dataType: string;
    }>;
    const definitions = columns.map((column) => {
      const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
      return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
    });
    await client.execute(`CREATE TABLE "church_members" (${definitions.join(", ")})`);
  }

  async function seed(row: RollSeed) {
    await client.execute({
      sql: `INSERT INTO church_members (id, church_id, permanent_member_no, global_person_id, first_name, last_name, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        row.id,
        row.churchId,
        row.memberNo,
        row.identityId,
        "Joyful",
        "Papilla",
        row.status,
        "2026-01-01T00:00:00.000Z",
      ],
    });
  }

  /** The same shape the roll uses: scope in, folded copies out. */
  async function rollAsRead(scopeIds: string[]) {
    const db = drizzle(client);
    const rows = await db
      .select()
      .from(schema.churchMembers)
      .where(
        and(
          inArray(schema.churchMembers.churchId, scopeIds),
          foldedTombstoneExclusion(scopeIds),
        ),
      );
    return rows.map((row) => row.id);
  }

  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    await createRollTable();
    vi.mocked(getDb).mockResolvedValue(drizzle(client) as never);
    // Her two records after the merge: live on the mother roll, archived copy on
    // the daughter's, both naming the same person.
    await seed(roll({ id: "mem_tbchurch_001", churchId: TB, status: "active" }));
    await seed(roll({ id: "mem_yesteam_001", churchId: YT, status: "archived" }));
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  it("shows her once on the shared roll, which is the live pair", async () => {
    expect(await rollAsRead([TB, YT])).toEqual(["mem_tbchurch_001"]);
  });

  it("shows her once whichever of the two churches is open", async () => {
    expect(await rollAsRead([YT, TB])).toEqual(["mem_tbchurch_001"]);
  });

  it("does not hide the rest of the daughter's roll", async () => {
    await seed(
      roll({ id: "mem_yesteam_002", churchId: YT, memberNo: "CCOS-2026-00002", identityId: "per_paul" }),
    );
    const ids = await rollAsRead([TB, YT]);
    expect(ids).toContain("mem_yesteam_002");
    expect(ids).not.toContain("mem_yesteam_001");
  });

  it("still lists a real archive at a church with no shared register", async () => {
    // Independent church: her live record is outside the view, so the archived
    // row here is not a copy of anything the reader can see. It stays.
    expect(await rollAsRead([YT])).toEqual(["mem_yesteam_001"]);
  });
});
