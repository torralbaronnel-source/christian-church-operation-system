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
import { attendanceStatusLabels, attendanceStatusOf } from "@/features/membership/member-identity-directory";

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

  it("receives a church outside the organization as a visitor", async () => {
    // This used to be refused outright. A permanent pass names a person rather
    // than a church's count, so a card from a church in another organization is
    // still a real card: it is received as a guest instead of turned away.
    const issued = await ensurePermanentPass("mem_yes_005");
    const scan = await resolveMemberScan(issued!.payload, "cch_far", ["cch_far"]);

    expect(scan.kind).toBe("visitor");
    expect(scan.match?.name).toBe("Ronnel Torralba");
    // Her own roll and her own number: nothing is copied onto Faraway's roll.
    expect(scan.match?.churchId).toBe("cch_yes");
  });
});

describe("the register's rule decides the person, not the calendar's", () => {
  it("stops counting her as a member once the register closes, and receives her as a guest", async () => {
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

    // The closed register is still honoured: her roll is not readable here, so
    // she is never filed as one of this church's members...
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.attendanceStatus).toBe("visitor");
    expect(result.data.memberChurchId).toBe("cch_yes");
    // ...but the person standing at the door is a guest of this service, not a
    // failed scan.
    expect(await written()).toBe(1);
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

describe("a card from any church is received as a visitor", () => {
  /** A member of a church in another organization entirely. */
  async function visitingMember(id = "mem_far_001") {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, "cch_far", "CCOS-2026-00031", "Grace", "Bautista", "Youth", "active", "2026-01-04T00:00:00.000Z"],
    );
    return ensurePermanentPass(id);
  }

  const atTheMothersService = (memberRef: string) => ({
    eventId: "evt_tb_01",
    memberRef,
    method: "qr-scan" as const,
    actorRole: "usher",
    churchId: "cch_tb",
  });

  it("admits her at this church's service, keeping her name and number", async () => {
    const issued = await visitingMember();
    const before = await rollCount();

    const result = await markPresent(atTheMothersService(issued!.payload));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.memberName).toBe("Grace Bautista");
    expect(result.data.attendanceStatus).toBe("visitor");
    // Filed against her own roll in the other church, on the service run here.
    expect(result.data.memberChurchId).toBe("cch_far");
    expect(result.data.churchId).toBe("cch_tb");
    // A scan never creates a membership: the rolls are exactly as many as before.
    expect(await rollCount()).toBe(before);
    // And the trail says what happened, so the rule can be checked afterwards.
    expect(await lastScan()).toEqual({
      outcome: "visitor",
      reason: "pass_from_other_church",
    });
  });

  it("writes the row with her details, the badge and who marked her", async () => {
    const issued = await visitingMember();
    await markPresent(atTheMothersService(issued!.payload));

    const rows = await client.execute(
      `SELECT member_no, member_name, member_church_id, attendance_status, method, marked_by_role FROM event_checkins`,
    );
    const row = rows.rows[0]!;
    expect(row["member_no"]).toBe("CCOS-2026-00031");
    expect(row["member_name"]).toBe("Grace Bautista");
    expect(row["member_church_id"]).toBe("cch_far");
    expect(row["attendance_status"]).toBe("visitor");
    expect(row["method"]).toBe("qr-scan");
    expect(row["marked_by_role"]).toBe("usher");
  });

  it("counts her once only, however many times the card is scanned", async () => {
    const issued = await visitingMember();
    expect((await markPresent(atTheMothersService(issued!.payload))).ok).toBe(true);

    const again = await markPresent(atTheMothersService(issued!.payload));
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error).toContain("already marked present");
    expect(await written()).toBe(1);
  });

  it("counts a sister church's member as a member, not a visitor", async () => {
    // The two churches read one register, so she is one of them - the guest rule
    // is for a card from outside that register, not for a shared service.
    const issued = await ensurePermanentPass("mem_yes_005");
    const result = await markPresent(atTheMothersService(issued!.payload));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.attendanceStatus).toBe("member");
  });

  it("still refuses a card whose only membership has ended", async () => {
    // A guest is a guest. Somebody who has left the church they belonged to is
    // not a visitor, because their card no longer speaks for a live roll.
    const issued = await visitingMember("mem_far_gone");
    await insert(`UPDATE church_members SET status = 'inactive' WHERE id = 'mem_far_gone'`, []);

    const result = await markPresent(atTheMothersService(issued!.payload));
    expect(result.ok).toBe(false);
    expect(await written()).toBe(0);
  });
});

describe("the two attendance labels", () => {
  it("says Visitor for a guest and Member for anything else", () => {
    expect(attendanceStatusLabels.visitor).toBe("Visitor");
    expect(attendanceStatusLabels.member).toBe("Member");
    expect(attendanceStatusOf("visitor")).toBe("visitor");
    expect(attendanceStatusOf("member")).toBe("member");
    // A row written before the status existed, or a status invented later, is
    // read as a member rather than quietly turning somebody into a guest.
    expect(attendanceStatusOf(null)).toBe("member");
    expect(attendanceStatusOf(undefined)).toBe("member");
    expect(attendanceStatusOf("something-else")).toBe("member");
  });
});

/** How many roll rows exist, so a scan can prove it created none. */
async function rollCount(): Promise<number> {
  const result = await client.execute(`SELECT count(*) AS n FROM church_members`);
  return Number(result.rows[0]?.["n"] ?? 0);
}

/** The most recent line in the scan trail. */
async function lastScan(): Promise<{ outcome: unknown; reason: unknown }> {
  const result = await client.execute(
    `SELECT outcome, reason_code FROM qr_scan_logs ORDER BY scanned_at DESC, rowid DESC LIMIT 1`,
  );
  return {
    outcome: result.rows[0]?.["outcome"],
    reason: result.rows[0]?.["reason_code"],
  };
}
