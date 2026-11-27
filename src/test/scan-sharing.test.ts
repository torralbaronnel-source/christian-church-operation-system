import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { markPresent } from "@/features/events/events.server";
import { canMarkAttendance } from "@/features/events/events-directory";
import { memberCanAttend } from "@/features/membership/membership-directory";
import { ensurePermanentPass, resolveMemberScan } from "@/features/membership/member-identity.server";

// Who may scan whom at a shared door.
//
// Two people, two rolls, two churches under one organization: the daughter may
// count the mother's members and the mother may count hers, whichever of the two
// created the event or the member. The pass is what makes that safe, because it
// names a person rather than a number that two churches both print.
//
// The two halves of that are governed by *different* stored rules, and this file
// exists to keep them apart: `events` decides which calendar a desk may open,
// `member_registry` decides whose rolls may be read for a person.

const { CHURCHES } = vi.hoisted(() => ({
  CHURCHES: [
    { id: "cch_tb", slug: "tb", name: "The Blessed Church" },
    { id: "cch_yes", slug: "yes", name: "Yes Team" },
    { id: "cch_far", slug: "far", name: "Faraway Chapel" },
  ],
}));

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn(async () => {}) }));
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
  ["member_identities", schema.memberIdentities],
  ["member_qr_tokens", schema.memberQrTokens],
  ["qr_scan_logs", schema.qrScanLogs],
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

/** A future date, so the desk treats the event as checkable. */
const EVENT_DATE = "2027-03-07";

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
  // "customized" is what a centralized organization reads as shared - the state
  // the live database carries for this pair.
  for (const key of ["events", "attendance", "member_registry"]) {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state) VALUES (?, ?, ?, ?, ?)`,
      [`pol_${key}`, "org_jcfbc", null, key, "customized"],
    );
  }

  // A daughter church member, and a mother church member.
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_yes_005", "cch_yes", "CCOS-2026-00005", "Ronnel", "Torralba", "Youth", "active", "2026-01-03T00:00:00.000Z"],
  );
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_tb_001", "cch_tb", "CCOS-2026-00001", "Joyful", "Papilla", "Worship", "active", "2026-01-02T00:00:00.000Z"],
  );

  // One service each, so either church can be the one that ran it.
  await insert(
    `INSERT INTO church_events (id, church_id, title, location, event_date, starts_at, ends_at, status, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["evt_tb_01", "cch_tb", "Sunday Service", "Cabanatuan", EVENT_DATE, "09:00", "11:00", "open", "owner", "2026-12-01T00:00:00.000Z"],
  );
  await insert(
    `INSERT INTO church_events (id, church_id, title, location, event_date, starts_at, ends_at, status, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["evt_yes_01", "cch_yes", "Youth Service", "San Antonio", EVENT_DATE, "14:00", "16:00", "open", "owner", "2026-12-01T00:00:00.000Z"],
  );
}

/** How many check-ins the desk actually wrote. */
async function written(): Promise<number> {
  const result = await client.execute(`SELECT count(*) AS n FROM event_checkins`);
  return Number(result.rows[0]?.["n"] ?? 0);
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);
  vi.mocked(getActivityDb).mockResolvedValue(db as never);
  for (const [name, table] of TABLES) await createTable(name, table);
  await seed();
});

describe("either church counts the other's members", () => {
  it("accepts the daughter's pass at the mother's own service, keeping her details", async () => {
    const issued = await ensurePermanentPass("mem_yes_005");
    expect(issued).not.toBeNull();

    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Her real name and ministry, not her number standing in for them.
    expect(result.data.memberName).toBe("Ronnel Torralba");
    expect(result.data.ministry).toBe("Youth");
    // Filed under the church that ran the service, on the roll she stands on.
    expect(result.data.churchId).toBe("cch_tb");
    expect(result.data.memberChurchId).toBe("cch_yes");
  });

  it("accepts the mother's member at the daughter's service", async () => {
    const issued = await ensurePermanentPass("mem_tb_001");
    const result = await markPresent({
      eventId: "evt_yes_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_yes",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.memberName).toBe("Joyful Papilla");
    expect(result.data.churchId).toBe("cch_yes");
    expect(result.data.memberChurchId).toBe("cch_tb");
  });

  it("still marks the person present only once at the same service", async () => {
    const issued = await ensurePermanentPass("mem_yes_005");
    const input = {
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan" as const,
      actorRole: "usher",
      churchId: "cch_tb",
    };

    expect((await markPresent(input)).ok).toBe(true);
    expect((await markPresent(input)).ok).toBe(false);
    expect(await written()).toBe(1);
  });

  it("refuses a church outside the organization", async () => {
    const issued = await ensurePermanentPass("mem_yes_005");
    const scan = await resolveMemberScan(issued!.payload, "cch_far", ["cch_far"]);
    expect(scan.kind).toBe("not_a_member");
  });
});

describe("the register's rule decides the person, not the calendar's", () => {
  it("refuses the pass when the church has closed its register, and writes nothing", async () => {
    // The schedule is still shared; only the member register is closed.
    await insert(`UPDATE organizational_policies SET state = 'restricted' WHERE policy_key = 'member_registry'`, []);

    const issued = await ensurePermanentPass("mem_yes_005");
    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(false);
    // A closed register is not readable, so her roll cannot be named here - and
    // the scanner is never told which church does hold her.
    expect(await written()).toBe(0);
  });

  it("still accepts the pass at its own service when only the schedule is closed", async () => {
    // The reverse disagreement: register shared, calendar closed. The sister's
    // service is out of reach, but her member is still on a roll this church may
    // read, so the mother's own desk keeps working.
    await insert(`UPDATE organizational_policies SET state = 'restricted' WHERE policy_key = 'events'`, []);

    const issued = await ensurePermanentPass("mem_yes_005");
    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.memberChurchId).toBe("cch_yes");
  });

  it("cannot open the sister's event once the schedule is closed", async () => {
    await insert(`UPDATE organizational_policies SET state = 'restricted' WHERE policy_key = 'events'`, []);
    const issued = await ensurePermanentPass("mem_yes_005");
    const result = await markPresent({
      eventId: "evt_yes_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("That event no longer exists.");
    expect(await written()).toBe(0);
  });
});

describe("an usher may count anyone on the membership", () => {
  it("lets an usher mark attendance, and not a finance officer", () => {
    expect(canMarkAttendance("usher")).toBe(true);
    expect(canMarkAttendance("finance-officer")).toBe(false);
  });

  it("counts a sister church's member from the mother church's desk", async () => {
    const issued = await ensurePermanentPass("mem_yes_005");
    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    expect(result.ok).toBe(true);
  });
});

describe("a roll row that has ended does not answer the door", () => {
  it("refuses a pass whose membership has ended, and says why", async () => {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_gone", "cch_yes", "CCOS-2026-00077", "Visiting", "Preacher", "active", "2026-01-05T00:00:00.000Z"],
    );
    const issued = await ensurePermanentPass("mem_yes_gone");
    await insert(`UPDATE church_members SET status = 'inactive' WHERE id = 'mem_yes_gone'`, []);

    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Names the church and the fix, and never where the person really stands.
    expect(result.error).toContain("is not active");
    expect(result.error).toContain("The Blessed Church");
    expect(result.error).not.toContain("Yes Team");
    expect(await written()).toBe(0);
  });

  it("refuses an archived roll row, which is a folded twin", async () => {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_folded", "cch_yes", "CCOS-2026-00078", "Folded", "Twin", "active", "2026-01-06T00:00:00.000Z"],
    );
    const issued = await ensurePermanentPass("mem_yes_folded");
    await insert(`UPDATE church_members SET status = 'archived' WHERE id = 'mem_yes_folded'`, []);

    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    expect(result.ok).toBe(false);
    expect(await written()).toBe(0);
  });

  it("still counts a visitor and a new convert, who are exactly who turns up", () => {
    expect(memberCanAttend("visitor")).toBe(true);
    expect(memberCanAttend("new_convert")).toBe(true);
    expect(memberCanAttend("active")).toBe(true);
    expect(memberCanAttend("under_care")).toBe(true);
    expect(memberCanAttend("inactive")).toBe(false);
    expect(memberCanAttend("archived")).toBe(false);
    // A status invented later must be considered on purpose, not let through.
    expect(memberCanAttend("suspended")).toBe(false);
  });

  it("accepts a member still under care", async () => {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_care", "cch_yes", "CCOS-2026-00079", "Under", "Care", "active", "2026-01-07T00:00:00.000Z"],
    );
    const issued = await ensurePermanentPass("mem_yes_care");
    await insert(`UPDATE church_members SET status = 'under_care' WHERE id = 'mem_yes_care'`, []);

    const result = await markPresent({
      eventId: "evt_tb_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    expect(result.ok).toBe(true);
  });
});
