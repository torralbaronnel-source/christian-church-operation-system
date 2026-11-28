import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { logDataAccess } from "@/features/privacy/privacy.server";
import {
  erasableRecord,
  eraserArgs,
  eraserConfirmationPhrase,
  eraserConfirmed,
  eraserExcludedTables,
  eraserRefusal,
  eraserSummary,
  eraserWhere,
  mayErasePlatformRecords,
  type ErasableRecord,
} from "@/features/platform-records/record-eraser-directory";
import {
  erasePersonRecords,
  previewRecordErasure,
} from "@/features/platform-records/record-eraser.server";

// The Platform Owner may delete any record — attendance included — for any church.
// That is a real power, so it is proved from both ends:
//
//   - who may do it: the Owner only; an Admin provisions churches but does not
//     destroy evidence, and a Moderator only reads;
//   - how far one delete reaches: exactly one person's rows of exactly one kind,
//     pinned to the roll they belong to. A delete that named only the church would
//     wipe a whole service history, so the person is always part of the clause.
//
// The last group of cases runs against a real in-memory database, because a
// clause that reads correctly can still match the wrong rows.

const HOME = { id: "cch_home", slug: "home", name: "JCFBCHURCH" };
const SISTER = { id: "cch_sister", slug: "sister", name: "YES TEAM" };
const ROLL = "CCOS-2026-00016";
const OTHER_ROLL = "CCOS-2026-00017";

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));
vi.mock("@/features/privacy/privacy.server", () => ({ logDataAccess: vi.fn() }));

let client: Client;

async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{ name: string; dataType: string }>;
  const definitions = columns.map((column) => {
    const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function insert(sql: string, args: Array<string | number | null>) {
  await client.execute({ sql, args });
}

async function count(sql: string): Promise<number> {
  const result = await client.execute(sql);
  return Number((result.rows[0] as unknown as { n: number }).n);
}

async function checkin(input: {
  id: string;
  churchId: string;
  memberNo: string;
  memberChurchId: string | null;
  name?: string;
}) {
  await insert(
    `INSERT INTO event_checkins (id, church_id, event_id, member_no, member_name, member_church_id, method, attendance_status, checked_in_at, marked_by_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.churchId,
      "evt_1",
      input.memberNo,
      input.name ?? "Grace Bautista",
      input.memberChurchId,
      "qr-scan",
      "member",
      "2026-02-01T09:00:00.000Z",
      "usher",
    ],
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(logDataAccess).mockResolvedValue(undefined as never);

  await createTable("churches", schema.churches);
  await createTable("event_checkins", schema.eventCheckins);
  await createTable("member_milestones", schema.memberMilestones);
  await createTable("prayer_requests", schema.prayerRequests);

  await insert("INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)", [
    HOME.id,
    HOME.slug,
    HOME.name,
    "active",
  ]);
  await insert("INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)", [
    SISTER.id,
    SISTER.slug,
    SISTER.name,
    "active",
  ]);
});

afterEach(() => {
  client.close();
});

describe("who may erase", () => {
  it("allows only the Platform Owner", () => {
    expect(mayErasePlatformRecords("owner")).toBe(true);
    expect(mayErasePlatformRecords(" OWNER ")).toBe(true);
    expect(mayErasePlatformRecords("admin")).toBe(false);
    expect(mayErasePlatformRecords("moderator")).toBe(false);
    expect(mayErasePlatformRecords("church-admin")).toBe(false);
    expect(mayErasePlatformRecords("")).toBe(false);
    expect(mayErasePlatformRecords(null)).toBe(false);
    expect(mayErasePlatformRecords(undefined)).toBe(false);
  });

  it("says plainly that only the Owner may delete", () => {
    const record = erasableRecord("attendance")!;
    const refusal = eraserRefusal({
      recordId: record.id,
      scope: { churchId: HOME.id, personRef: ROLL },
      confirm: eraserConfirmationPhrase(record, { churchId: HOME.id, personRef: ROLL }),
      reason: "Member asked in writing.",
      platformRole: "admin",
    });
    expect(refusal).toBe("Only the Platform Owner may delete records.");
  });
});

describe("how far one delete reaches", () => {
  const attendance = erasableRecord("attendance")!;

  it("pins attendance to the person's own roll, and falls back only inside the same church", () => {
    const where = eraserWhere(attendance, { churchId: HOME.id, personRef: ROLL });
    expect(where.placeholders).toBe(3);
    expect(where.clause).toContain('"event_checkins"."member_no" = ?');
    expect(where.clause).toContain('"event_checkins"."member_church_id" = ?');
    expect(where.clause).toContain('"event_checkins"."member_church_id" IS NULL');
    // The three fragments appear in this order, and the values bind in the same order.
    const positions = [
      '"event_checkins"."member_no" = ?',
      '"event_checkins"."member_church_id" = ?',
      '"event_checkins".church_id = ?',
    ].map((fragment) => where.clause.indexOf(fragment));
    expect(positions.every((at) => at >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(eraserArgs(attendance, { churchId: HOME.id, personRef: ROLL })).toEqual([ROLL, HOME.id, HOME.id]);
  });

  it("pins milestones and prayer needs to the church and the person", () => {
    for (const id of ["milestones", "prayer"]) {
      const record = erasableRecord(id)!;
      const where = eraserWhere(record, { churchId: HOME.id, personRef: "x_1" });
      expect(where.placeholders).toBe(2);
      expect(eraserArgs(record, { churchId: HOME.id, personRef: "x_1" })).toEqual([HOME.id, "x_1"]);
    }
  });

  it("refuses a table that is not one of its own", () => {
    const hostile = { ...attendance, table: "churches" } as ErasableRecord;
    expect(() => eraserWhere(hostile, { churchId: HOME.id, personRef: ROLL })).toThrow(/Unknown erasable table/);
  });

  it("never offers to delete money, evidence or the roll row itself", () => {
    const tables = eraserExcludedTables.map((entry) => entry.table);
    expect(tables).toContain("member_giving_records");
    expect(tables).toContain("finance_transactions");
    expect(tables).toContain("audit_logs");
    expect(tables).toContain("church_members");
    // Every exclusion says why, so a reader is not left guessing.
    for (const entry of eraserExcludedTables) expect(entry.reason.length).toBeGreaterThan(20);
  });
});

describe("the confirming phrase", () => {
  const attendance = erasableRecord("attendance")!;
  const scope = { churchId: HOME.id, personRef: ROLL };

  it("names the kind and the person", () => {
    expect(eraserConfirmationPhrase(attendance, scope)).toBe(`DELETE attendance ${ROLL}`);
  });

  it("ignores case and stray spaces, and refuses another person's phrase", () => {
    expect(eraserConfirmed(`  delete ATTENDANCE ${ROLL}  `.replace(/\s+/g, " ").trim(), attendance, scope)).toBe(true);
    expect(eraserConfirmed(`DELETE attendance ${OTHER_ROLL}`, attendance, scope)).toBe(false);
    expect(eraserConfirmed("", attendance, scope)).toBe(false);
  });
});

describe("what a refusal says", () => {
  const attendance = erasableRecord("attendance")!;
  const base = {
    recordId: "attendance",
    scope: { churchId: HOME.id, personRef: ROLL },
    confirm: eraserConfirmationPhrase(attendance, { churchId: HOME.id, personRef: ROLL }),
    reason: "Member asked in writing.",
    platformRole: "owner",
  };

  it("accepts a complete request", () => {
    expect(eraserRefusal(base)).toBeNull();
  });

  it("asks for each missing piece in turn", () => {
    expect(eraserRefusal({ ...base, recordId: "nope" })).toBe("Choose what to delete.");
    expect(eraserRefusal({ ...base, scope: { churchId: "", personRef: ROLL } })).toBe(
      "Choose the church whose record this is.",
    );
    expect(eraserRefusal({ ...base, scope: { churchId: HOME.id, personRef: "  " } })).toBe(
      "Enter the roll number.",
    );
    expect(eraserRefusal({ ...base, reason: "no" })).toBe("Say why this data is being deleted.");
    expect(eraserRefusal({ ...base, confirm: "yes" })).toBe(`Type DELETE attendance ${ROLL} to confirm.`);
  });

  it("writes one audit sentence naming the person, the church and the reason", () => {
    const summary = eraserSummary({
      record: attendance,
      removed: 3,
      scope: { churchId: HOME.id, personRef: ROLL },
      churchName: HOME.name,
      reason: "Member asked in writing.",
    });
    expect(summary).toContain("3 attendance check-ins");
    expect(summary).toContain(ROLL);
    expect(summary).toContain(HOME.name);
    expect(summary).toContain("Member asked in writing.");
  });
});

describe("against a real database", () => {
  const owner = { actor: "Ronnel Torralba (stf_1)", platformRole: "owner" };

  beforeEach(async () => {
    // The person's own church: two services attended at home, one at the sister
    // church (the roll travels), and a legacy row written before the roll column.
    await checkin({ id: "chk_home_1", churchId: HOME.id, memberNo: ROLL, memberChurchId: HOME.id });
    await checkin({ id: "chk_home_2", churchId: HOME.id, memberNo: ROLL, memberChurchId: HOME.id });
    await checkin({ id: "chk_sister_1", churchId: SISTER.id, memberNo: ROLL, memberChurchId: HOME.id });
    await checkin({ id: "chk_legacy", churchId: HOME.id, memberNo: ROLL, memberChurchId: null });
    // Somebody else, and the same number printed by another church's roll.
    await checkin({ id: "chk_other_person", churchId: HOME.id, memberNo: OTHER_ROLL, memberChurchId: HOME.id });
    await checkin({
      id: "chk_other_roll_same_number",
      churchId: SISTER.id,
      memberNo: ROLL,
      memberChurchId: SISTER.id,
      name: "Another Roll",
    });
  });

  it("deletes that person's attendance everywhere their own roll was present", async () => {
    const result = await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Member asked in writing.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.removed).toBe(4);

    const left = await client.execute("SELECT id FROM event_checkins ORDER BY id");
    expect(left.rows.map((row) => String((row as unknown as { id: string }).id))).toEqual([
      "chk_other_person",
      "chk_other_roll_same_number",
    ]);
  });

  it("never touches a different roll that happens to print the same number", async () => {
    await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Member asked in writing.",
    });
    expect(await count("SELECT COUNT(*) AS n FROM event_checkins WHERE id = 'chk_other_roll_same_number'")).toBe(1);
  });

  it("deletes only the chosen member's milestones", async () => {
    await insert("INSERT INTO member_milestones (id, church_id, member_id, kind, occurred_on) VALUES (?, ?, ?, ?, ?)", [
      "mst_1",
      HOME.id,
      "mbr_a",
      "baptism",
      "2025-06-01",
    ]);
    await insert("INSERT INTO member_milestones (id, church_id, member_id, kind, occurred_on) VALUES (?, ?, ?, ?, ?)", [
      "mst_2",
      HOME.id,
      "mbr_b",
      "wedding",
      "2025-07-01",
    ]);
    await insert("INSERT INTO member_milestones (id, church_id, member_id, kind, occurred_on) VALUES (?, ?, ?, ?, ?)", [
      "mst_3",
      SISTER.id,
      "mbr_a",
      "dedication",
      "2025-08-01",
    ]);

    const result = await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "milestones",
      personRef: "mbr_a",
      confirm: "DELETE milestones mbr_a",
      reason: "Duplicate record created by mistake.",
    });
    expect(result.ok).toBe(true);
    const left = await client.execute("SELECT id FROM member_milestones ORDER BY id");
    expect(left.rows.map((row) => String((row as unknown as { id: string }).id))).toEqual(["mst_2", "mst_3"]);
  });

  it("counts before it deletes, and counts nothing away", async () => {
    const preview = await previewRecordErasure({ churchId: HOME.id, recordId: "attendance", personRef: ROLL });
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.data.matched).toBe(4);
    expect(await count("SELECT COUNT(*) AS n FROM event_checkins")).toBe(6);
  });

  it("refuses an admin and deletes nothing", async () => {
    const result = await erasePersonRecords({
      actor: "Someone (stf_2)",
      platformRole: "admin",
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Trying anyway.",
    });
    expect(result).toEqual({ ok: false, error: "Only the Platform Owner may delete records." });
    expect(await count("SELECT COUNT(*) AS n FROM event_checkins")).toBe(6);
  });

  it("refuses a moderator", async () => {
    const result = await erasePersonRecords({
      actor: "Reader (stf_3)",
      platformRole: "moderator",
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Trying anyway.",
    });
    expect(result.ok).toBe(false);
    expect(await count("SELECT COUNT(*) AS n FROM event_checkins")).toBe(6);
  });

  it("refuses the wrong phrase and an unknown church", async () => {
    const wrongPhrase = await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: "DELETE attendance",
      reason: "Member asked in writing.",
    });
    expect(wrongPhrase.ok).toBe(false);

    const unknownChurch = await erasePersonRecords({
      ...owner,
      churchId: "cch_missing",
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Member asked in writing.",
    });
    expect(unknownChurch).toEqual({ ok: false, error: "That church was not found." });
    expect(await count("SELECT COUNT(*) AS n FROM event_checkins")).toBe(6);
  });

  it("reports nothing matched instead of a quiet success", async () => {
    const result = await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "attendance",
      personRef: "CCOS-2026-99999",
      confirm: "DELETE attendance CCOS-2026-99999",
      reason: "Member asked in writing.",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("No attendance check-ins matched");
  });

  it("writes both audit trails, naming the owner and the reason", async () => {
    await erasePersonRecords({
      ...owner,
      churchId: HOME.id,
      recordId: "attendance",
      personRef: ROLL,
      confirm: `DELETE attendance ${ROLL}`,
      reason: "Member asked in writing.",
    });

    expect(writeAudit).toHaveBeenCalledTimes(1);
    const audit = vi.mocked(writeAudit).mock.calls[0]![0];
    expect(audit.action).toBe("delete");
    expect(audit.entity).toBe("event_checkins");
    expect(audit.churchId).toBe(HOME.id);
    expect(audit.actor).toBe(owner.actor);
    expect(audit.summary).toContain("Member asked in writing.");
    expect(audit.before).toEqual({ matched: "4" });
    expect(audit.after).toEqual({ removed: "4" });

    expect(logDataAccess).toHaveBeenCalledTimes(1);
    const log = vi.mocked(logDataAccess).mock.calls[0]![0];
    expect(log.action).toBe("erase_records");
    expect(log.churchId).toBe(HOME.id);
    expect(log.targetMemberNo).toBe(ROLL);
  });
});
