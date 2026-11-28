import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { dashboardSnapshot } from "@/features/dashboard/dashboard.server";

/**
 * The dashboard's one read, against a real database.
 *
 * The rules are tested on their own; this file proves the wiring: one church's
 * rows and nobody else's, a church that has never marked a service is not told
 * its whole roll has backslid, and money is counted with the ledger's filter.
 */

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  getRequest: () => new Request("https://coss.life/"),
}));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["organizations", schema.organizations],
  ["organizational_policies", schema.organizationalPolicies],
  ["church_events", schema.churchEvents],
  ["event_checkins", schema.eventCheckins],
  ["church_members", schema.churchMembers],
  ["finance_transactions", schema.financeTransactions],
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

/** A plain local date `daysAgo` before today, the way the desk writes dates. */
function isoDay(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const today = isoDay(0);

async function seed() {
  for (const [id, slug, name] of [
    ["cch_one", "one", "One Church"],
    ["cch_two", "two", "Two Church"],
  ]) {
    await insert(`INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)`, [
      id!,
      slug!,
      name!,
      "active",
    ]);
  }
  for (const [id, churchId, no, first, last, status, ministry, joined] of [
    ["mem_a", "cch_one", "CCOS-2026-00001", "Joy", "Papilla", "active", "Worship", isoDay(400)],
    ["mem_b", "cch_one", "CCOS-2026-00002", "Ron", "Torralba", "active", "", isoDay(400)],
    ["mem_c", "cch_one", "CCOS-2026-00003", "Ada", "Reyes", "archived", "Youth", isoDay(400)],
    ["mem_other", "cch_two", "CCOS-2026-00001", "Abigail", "Abad", "active", "Youth", isoDay(400)],
  ]) {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, ministry, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id!, churchId!, no!, first!, last!, status!, ministry!, `${joined}T00:00:00.000Z`],
    );
  }
  for (const [id, churchId, title] of [
    ["evt_one", "cch_one", "Sunday Service"],
    ["evt_two", "cch_two", "Other Service"],
  ]) {
    await insert(
      `INSERT INTO church_events (id, church_id, title, location, event_date, status, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id!, churchId!, title!, "Cabanatuan", isoDay(-2), "open", "owner", `${isoDay(20)}T00:00:00.000Z`],
    );
  }
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);
  vi.mocked(getActivityDb).mockResolvedValue(db as never);
  for (const [name, table] of TABLES) await createTable(name, table);
  await seed();
});

describe("the dashboard's one read", () => {
  it("does not call the whole roll lapsed when no service was ever recorded", async () => {
    const snapshot = await dashboardSnapshot("cch_one", { today });
    expect(snapshot.attendanceRecorded).toBe(false);
    expect(snapshot.careTotal).toBe(0);
    expect(snapshot.care).toEqual([]);
    // The people are still counted; only the absence list stays quiet.
    expect(snapshot.members.total).toBe(2);
    expect(snapshot.members.active).toBe(2);
  });

  it("counts only this church's members and events", async () => {
    const snapshot = await dashboardSnapshot("cch_one", { today });
    expect(snapshot.churchName).toBe("One Church");
    expect(snapshot.members.total).toBe(2);
    expect(snapshot.events.map((event) => event.id)).toEqual(["evt_one"]);
  });

  it("leaves out an archived member from the roll count and from where people serve", async () => {
    const snapshot = await dashboardSnapshot("cch_one", { today });
    expect(snapshot.members.total).toBe(2);
    expect(snapshot.members.serving).toBe(1);
    expect(snapshot.ministries).toEqual([{ name: "Worship", count: 1 }]);
  });

  it("counts this week once a service is marked, and stops calling that person lapsed", async () => {
    await insert(
      `INSERT INTO event_checkins (id, church_id, event_id, member_no, member_name, member_church_id, method, checked_in_at, marked_by_role, attendance_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ["chk_1", "cch_one", "evt_one", "CCOS-2026-00001", "Joy Papilla", "cch_one", "qr-scan", `${today}T09:00:00.000Z`, "usher", "member"],
    );

    const snapshot = await dashboardSnapshot("cch_one", { today });
    expect(snapshot.attendanceRecorded).toBe(true);
    expect(snapshot.attendance.thisWeek).toBe(1);
    expect(snapshot.attendance.series[snapshot.attendance.series.length - 1]?.count).toBe(1);
    // The person who came is not on the call list; the one never seen is.
    expect(snapshot.care.map((row) => row.id)).toEqual(["mem_b"]);
  });

  it("adds money only when asked, and ignores transfers and adjustments", async () => {
    const off = await dashboardSnapshot("cch_one", { today });
    expect(off.giving).toBeNull();

    for (const [id, kind, minor, source, status] of [
      ["txn_1", "inflow", 250_00, "offering", "posted"],
      ["txn_2", "inflow", 900_00, "transfer", "posted"],
      ["txn_3", "inflow", 800_00, "adjustment", "posted"],
      ["txn_4", "inflow", 700_00, "offering", "void"],
    ]) {
      await insert(
        `INSERT INTO finance_transactions (id, church_id, kind, reference, amount_minor, occurred_at, status, source_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id!, "cch_one", kind!, id!, minor as number, `${today}T10:00:00.000Z`, status!, source!],
      );
    }

    const on = await dashboardSnapshot("cch_one", { today, includeFinance: true });
    expect(on.giving?.thisMonthMinor).toBe(250_00);
    expect(on.giving?.months).toHaveLength(6);
  });
});
