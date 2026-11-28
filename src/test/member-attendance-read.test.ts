import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { memberAttendanceHistory } from "@/features/membership/membership.server";

/**
 * One member's attendance, read from a real database.
 *
 * Two things must hold, and neither can be proved by reading the code: a record
 * from another church is refused unless the register is genuinely shared, and a
 * sister church's identical member number never counts toward someone's history.
 * Two churches printing "CCOS-2026-00001" for two different people is by design.
 */

const { CHURCHES } = vi.hoisted(() => ({
  CHURCHES: [
    { id: "cch_tb", slug: "tb", name: "The Blessed Church" },
    { id: "cch_yes", slug: "yes", name: "Yes Team" },
    { id: "cch_far", slug: "far", name: "Faraway Chapel" },
  ],
}));

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn(async () => {}) }));
vi.mock("@/features/privacy/privacy.server", () => ({ noteDirectoryExport: vi.fn(async () => {}) }));
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  getRequest: () => new Request("https://coss.life/"),
}));
vi.mock("@/lib/tenant.server", () => ({
  resolveTenant: vi.fn(async (churchId?: string | null) => {
    const row = CHURCHES.find((church) => church.id === churchId);
    return row ? { church: row } : { notFound: churchId ?? "" };
  }),
  otherChurchMessage: "That record belongs to another church.",
  missingChurchMessage: "Create a church in the platform portal first.",
  chooseChurchMessage: "Pick a church first.",
}));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["organizations", schema.organizations],
  ["organizational_policies", schema.organizationalPolicies],
  ["church_events", schema.churchEvents],
  ["event_checkins", schema.eventCheckins],
  ["church_members", schema.churchMembers],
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

async function seed() {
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
      "centralized",
    ]);
  }
  // "customized" is how a centralized organization reads as shared - the state
  // the live database carries for this pair.
  await insert(
    `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state) VALUES (?, ?, ?, ?, ?)`,
    ["pol_registry", "org_jcfbc", null, "member_registry", "customized"],
  );

  // Two different people, each legitimately holding the same number.
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_tb_001", "cch_tb", "CCOS-2026-00001", "Joyful", "Papilla", "Worship", "active", `${isoDay(400)}T00:00:00.000Z`],
  );
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_yes_001", "cch_yes", "CCOS-2026-00001", "Abigail", "Abad", "Youth", "active", `${isoDay(400)}T00:00:00.000Z`],
  );

  for (const [id, churchId, title] of [
    ["evt_tb_01", "cch_tb", "Sunday Service"],
    ["evt_yes_01", "cch_yes", "Youth Service"],
  ]) {
    await insert(
      `INSERT INTO church_events (id, church_id, title, location, event_date, status, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id!, churchId!, title!, "Cabanatuan", isoDay(1), "completed", "owner", `${isoDay(30)}T00:00:00.000Z`],
    );
  }

  // The mother's member was in church three times on her own roll.
  for (const [index, back] of [3, 10, 17].entries()) {
    await insert(
      `INSERT INTO event_checkins (id, church_id, event_id, member_no, member_name, member_church_id, method, checked_in_at, marked_by_role, attendance_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `chk_tb_${index}`,
        "cch_tb",
        "evt_tb_01",
        "CCOS-2026-00001",
        "Joyful Papilla",
        "cch_tb",
        "qr-scan",
        `${isoDay(back)}T09:00:00.000Z`,
        "usher",
        "member",
      ],
    );
  }
  // The daughter's different person shares the number, on her own roll.
  await insert(
    `INSERT INTO event_checkins (id, church_id, event_id, member_no, member_name, member_church_id, method, checked_in_at, marked_by_role, attendance_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["chk_yes_0", "cch_yes", "evt_yes_01", "CCOS-2026-00001", "Abigail Abad", "cch_yes", "manual", `${isoDay(4)}T09:00:00.000Z`, "usher", "member"],
  );
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);
  vi.mocked(getActivityDb).mockResolvedValue(db as never);
  for (const [name, table] of TABLES) await createTable(name, table);
  await seed();
});

describe("one member's attendance, read from the database", () => {
  it("returns their visits newest first, with the service that counted them", async () => {
    const result = await memberAttendanceHistory("mem_tb_001", "cch_tb");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.memberName).toBe("Joyful Papilla");
    expect(result.data.summary.total).toBe(3);
    expect(result.data.visits[0]?.eventTitle).toBe("Sunday Service");
    expect(result.data.summary.lastPresentAt?.slice(0, 10)).toBe(isoDay(3));
    // Three visits in a twelve-week window is someone who comes now and then;
    // "regular" is kept for at least half the weeks, which a test on the rule
    // covers with a weekly attender.
    expect(result.data.summary.weeksPresent).toBe(3);
    expect(result.data.summary.standing).toBe("occasional");
  });

  it("never counts a sister church's identical number", async () => {
    // The daughter's check-in is three weeks inside the window and would make
    // the mother's member look busier than she is.
    const result = await memberAttendanceHistory("mem_tb_001", "cch_tb");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.summary.total).toBe(3);
    expect(result.data.visits.some((visit) => visit.eventTitle === "Youth Service")).toBe(false);
  });

  it("refuses a member of a church that does not share its register", async () => {
    const result = await memberAttendanceHistory("mem_tb_001", "cch_far");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("another church");
  });

  it("answers for a shared sister church's member, because the roll showed them", async () => {
    const result = await memberAttendanceHistory("mem_yes_001", "cch_tb");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Her own roll, so only her own one visit - not the mother's three.
    expect(result.data.summary.total).toBe(1);
    expect(result.data.memberName).toBe("Abigail Abad");
  });

  it("says plainly when the record does not exist", async () => {
    const result = await memberAttendanceHistory("mem_nobody", "cch_tb");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("could not be found");
  });
});
