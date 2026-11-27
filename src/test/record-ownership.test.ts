import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { motherChurchIdOf, ownsRecordOf } from "@/lib/church-scope.server";
import { mergeNumberPlan, mergeSummary, recordOwnership } from "@/features/organization/record-ownership";

// Who owns a record, and what happens to the numbers when two rolls become one.
//
// The organization screen looked like decoration because it granted nothing on
// the write side: every edit, archive and delete refused the moment the record
// belonged to another church, so a mother church could see its daughter's roll
// and change none of it. These tests pin the rule from both ends — the pure
// decision, and the real stored mother link over a real schema.

const MOTHER = "cch_tb";
const DAUGHTER = "cch_yes";
const STRANGER = "cch_other";

describe("who owns a record", () => {
  it("owns its own record", () => {
    const verdict = recordOwnership({ viewerChurchId: MOTHER, recordChurchId: MOTHER });
    expect(verdict.owns).toBe(true);
    expect(verdict.via).toBe("own");
  });

  it("a mother church owns its daughter's record", () => {
    const verdict = recordOwnership({
      viewerChurchId: MOTHER,
      recordChurchId: DAUGHTER,
      recordMotherChurchId: MOTHER,
      viewerName: "The Blessed Church",
    });
    expect(verdict.owns).toBe(true);
    expect(verdict.via).toBe("mother");
    expect(verdict.reason).toContain("The Blessed Church");
  });

  it("a daughter does not own its mother's record", () => {
    // The mother of the mother is nobody, so the daughter owns nothing here.
    const verdict = recordOwnership({
      viewerChurchId: DAUGHTER,
      recordChurchId: MOTHER,
      recordMotherChurchId: null,
    });
    expect(verdict.owns).toBe(false);
    expect(verdict.via).toBe("none");
    expect(verdict.reason).toContain("not its mother church");
  });

  it("a sister church owns nothing of its sister's", () => {
    const verdict = recordOwnership({
      viewerChurchId: STRANGER,
      recordChurchId: DAUGHTER,
      recordMotherChurchId: MOTHER,
    });
    expect(verdict.owns).toBe(false);
  });

  it("refuses rather than guesses when there is no church context", () => {
    const verdict = recordOwnership({ viewerChurchId: "", recordChurchId: DAUGHTER });
    expect(verdict.owns).toBe(false);
    expect(verdict.reason).toContain("No church context");
  });
});

describe("numbers when a daughter's roll joins its mother", () => {
  const mother = [
    { id: "m1", permanentMemberNo: "CCOS-2026-00001" },
    { id: "m2", permanentMemberNo: "CCOS-2026-00002" },
  ];

  it("never moves a number the mother church already prints", () => {
    const plan = mergeNumberPlan({ mother, daughter: [] });
    expect(plan).toEqual([]);
  });

  it("keeps a daughter's number when it is free in the mother church", () => {
    const plan = mergeNumberPlan({
      mother,
      daughter: [{ id: "d1", permanentMemberNo: "CCOS-2026-00005" }],
    });
    expect(plan).toEqual([]);
  });

  it("moves only the collision, and past everything in use", () => {
    const plan = mergeNumberPlan({
      mother,
      daughter: [{ id: "d1", permanentMemberNo: "CCOS-2026-00001" }],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]?.id).toBe("d1");
    expect(plan[0]?.from).toBe("CCOS-2026-00001");
    expect(plan[0]?.to).toBe("CCOS-2026-00003");
  });

  it("treats another year as a different number, so she keeps it", () => {
    // CCOS-2024-00001 and CCOS-2026-00001 are not the same string, so two rows
    // may both live on one roll. A naive "compare the sequence" rule would have
    // renumbered her for no reason.
    const plan = mergeNumberPlan({
      mother,
      daughter: [{ id: "d1", permanentMemberNo: "CCOS-2024-00001" }],
    });
    expect(plan).toEqual([]);
  });

  it("keeps the moved member's year on the number it is given", () => {
    const plan = mergeNumberPlan({
      mother: [{ id: "m1", permanentMemberNo: "CCOS-2025-00001" }],
      daughter: [{ id: "d1", permanentMemberNo: "CCOS-2025-00001" }],
    });
    expect(plan[0]?.to).toBe("CCOS-2025-00002");
  });

  it("gives two colliding daughters two different numbers", () => {
    const plan = mergeNumberPlan({
      mother,
      daughter: [
        { id: "d1", permanentMemberNo: "CCOS-2026-00001" },
        { id: "d2", permanentMemberNo: "CCOS-2026-00002" },
      ],
    });
    expect(plan.map((move) => move.to)).toEqual(["CCOS-2026-00003", "CCOS-2026-00004"]);
  });

  it("never hands out a number twice, even against a daughter's free one", () => {
    const plan = mergeNumberPlan({
      mother,
      daughter: [
        { id: "d1", permanentMemberNo: "CCOS-2026-00001" },
        { id: "d2", permanentMemberNo: "CCOS-2026-00003" },
      ],
    });
    // d2 already prints 00003, so the moved row must not take it.
    expect(plan).toHaveLength(1);
    expect(plan[0]?.to).toBe("CCOS-2026-00004");
  });

  it("gives a blank number a real one", () => {
    const plan = mergeNumberPlan({
      mother,
      daughter: [{ id: "d1", permanentMemberNo: "   " }],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]?.to).toMatch(/^CCOS-\d{4}-\d{5}$/);
  });
});

describe("the sentence the console prints", () => {
  it("names the count and the changed numbers", () => {
    expect(
      mergeSummary({
        daughterName: "Yes Team",
        motherName: "The Blessed Church",
        members: 15,
        kept: 13,
        moved: 2,
      }),
    ).toBe(
      "15 members moved into The Blessed Church; 13 kept their number and 2 numbers changed. Their passes still work.",
    );
  });

  it("says so plainly when nothing needed changing", () => {
    expect(
      mergeSummary({
        daughterName: "Yes Team",
        motherName: "The Blessed Church",
        members: 4,
        kept: 4,
        moved: 0,
      }),
    ).toContain("none changed");
  });

  it("does not pretend an empty roll was moved", () => {
    expect(
      mergeSummary({ daughterName: "Yes Team", motherName: "The Blessed Church", members: 0, kept: 0, moved: 0 }),
    ).toContain("nobody on its roll");
  });
});

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TABLES: Array<[string, unknown]> = [["church_relationships", schema.churchRelationships]];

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

async function addRelationship(parent: string, child: string, status = "active") {
  await client.execute({
    sql: "INSERT INTO church_relationships (id, parent_church_id, child_church_id, relationship_type, status) VALUES (?, ?, ?, ?, ?)",
    args: [`rel_${parent}_${child}`, parent, child, "mother", status],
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

describe("the stored mother link, over the real schema", () => {
  it("reads the mother church of a daughter", async () => {
    await addRelationship(MOTHER, DAUGHTER);
    expect(await motherChurchIdOf(DAUGHTER)).toBe(MOTHER);
  });

  it("says nobody is its mother when no link exists", async () => {
    expect(await motherChurchIdOf(STRANGER)).toBeNull();
  });

  it("ignores an ended relationship", async () => {
    await addRelationship(MOTHER, DAUGHTER, "ended");
    expect(await motherChurchIdOf(DAUGHTER)).toBeNull();
  });

  it("lets the mother church change its daughter's record", async () => {
    await addRelationship(MOTHER, DAUGHTER);
    const verdict = await ownsRecordOf({ viewerChurchId: MOTHER, recordChurchId: DAUGHTER });
    expect(verdict.owns).toBe(true);
    expect(verdict.via).toBe("mother");
  });

  it("still refuses a daughter changing its mother's record", async () => {
    await addRelationship(MOTHER, DAUGHTER);
    const verdict = await ownsRecordOf({ viewerChurchId: DAUGHTER, recordChurchId: MOTHER });
    expect(verdict.owns).toBe(false);
  });

  it("still refuses a stranger, however the link is set", async () => {
    await addRelationship(MOTHER, DAUGHTER);
    const verdict = await ownsRecordOf({ viewerChurchId: STRANGER, recordChurchId: DAUGHTER });
    expect(verdict.owns).toBe(false);
  });

  it("always allows a church its own record without reading the link", async () => {
    const verdict = await ownsRecordOf({ viewerChurchId: DAUGHTER, recordChurchId: DAUGHTER });
    expect(verdict.owns).toBe(true);
    expect(verdict.via).toBe("own");
  });
});
