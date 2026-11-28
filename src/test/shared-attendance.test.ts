import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { loadAttendance, markPresent } from "@/features/events/events.server";
import { missingFromRoll } from "@/features/events/events-directory";
import { policyStateOf } from "@/features/organization/organization-directory";
import { ensurePermanentPass, resolveMemberScan } from "@/features/membership/member-identity.server";
import { findMemberByNo } from "@/features/membership/membership.server";

// Sharing the schedule and the attendance desk.
//
// The two churches sit under one centralized organization, so the member list
// already reads both rolls. The desk did not follow: it looked the event up
// against the open church alone, filled the roll from the open church alone, and
// filed every check-in under the open church - so a mother church could not
// count its daughter's service and the daughter's members were never found.
//
// Tenancy is stubbed, as in the identity suite: this file proves the sharing
// rule, not the tenant guard.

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
  chooseChurchMessage: "Pick a church first - more than one church is on this portal.",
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
  await insert(
    `INSERT INTO churches (id, slug, name, status, organization_id) VALUES (?, ?, ?, ?, ?)`,
    ["cch_tb", "tb", "The Blessed Church", "active", "org_jcfbc"],
  );
  await insert(
    `INSERT INTO churches (id, slug, name, status, organization_id) VALUES (?, ?, ?, ?, ?)`,
    ["cch_yes", "yes", "Yes Team", "active", "org_jcfbc"],
  );
  // A church in a different organization: the rule must never reach it.
  await insert(
    `INSERT INTO churches (id, slug, name, status, organization_id) VALUES (?, ?, ?, ?, ?)`,
    ["cch_far", "far", "Faraway Chapel", "active", "org_other"],
  );
  await insert(
    `INSERT INTO organizations (id, name, slug, governance) VALUES (?, ?, ?, ?)`,
    ["org_jcfbc", "JCFBC", "jcfbc", "centralized"],
  );
  await insert(
    `INSERT INTO organizations (id, name, slug, governance) VALUES (?, ?, ?, ?)`,
    ["org_other", "Another Work", "another-work", "centralized"],
  );
  // One parent row per subject, "customized", which a centralized organization
  // reads as shared - the same state the live database carries.
  for (const key of ["events", "attendance", "member_registry"]) {
    await insert(
      `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state) VALUES (?, ?, ?, ?, ?)`,
      [`pol_${key}`, "org_jcfbc", null, key, "customized"],
    );
  }

  // The same number in two churches: a different person in each.
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, title, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_tb_001", "cch_tb", "CCOS-2026-00001", "Joyful", "Papilla", null, "Worship", "active", "2026-01-02T00:00:00.000Z"],
  );
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, title, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["mem_yes_001", "cch_yes", "CCOS-2026-00001", "Abigail", "Abad", null, "Youth", "active", "2026-01-03T00:00:00.000Z"],
  );

  // The daughter church's service.
  await insert(
    `INSERT INTO church_events (id, church_id, title, location, event_date, starts_at, ends_at, status, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["evt_yes_01", "cch_yes", "Youth Service", "San Antonio", EVENT_DATE, "09:00", "11:00", "open", "owner", "2026-12-01T00:00:00.000Z"],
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

describe("the same number in two churches", () => {
  const roll = [
    { memberNo: "CCOS-2026-00001", name: "Joyful Papilla", churchId: "cch_tb", church: "The Blessed Church" },
    { memberNo: "CCOS-2026-00001", name: "Abigail Abad", churchId: "cch_yes", church: "Yes Team" },
  ];

  it("is two people, not one", () => {
    const result = missingFromRoll(roll, []);
    expect(result.total).toBe(2);
    expect(result.missing.map((person) => person.name)).toEqual(["Joyful Papilla", "Abigail Abad"]);
  });

  it("does not count a sister church's arrival as its own", () => {
    // The Blessed Church's 00001 arrived, at its own church.
    const result = missingFromRoll(roll, [{ memberNo: "CCOS-2026-00001", churchId: "cch_tb" }]);
    expect(result.missing.map((person) => person.name)).toEqual(["Abigail Abad"]);
  });

  it("clears the arrival in the church that actually checked in", () => {
    const result = missingFromRoll(roll, [{ memberNo: "CCOS-2026-00001", churchId: "cch_yes" }]);
    expect(result.missing.map((person) => person.name)).toEqual(["Joyful Papilla"]);
  });

  it("keeps the old number-only rule for a single-church roll", () => {
    // No church on either side: this is the shape that existed before sharing.
    const single = [{ memberNo: "CCOS-2026-00001", name: "Joyful Papilla" }];
    const result = missingFromRoll(single, [{ memberNo: "CCOS-2026-00001" }]);
    expect(result.total).toBe(0);
  });
});

describe("a policy key with two parent rows", () => {
  const rows = [
    { churchId: null, state: "inherited" },
    { churchId: null, state: "customized" },
    { churchId: "cch_tb", state: "restricted" },
  ];

  it("lets a closure win, whatever order the rows come back in", () => {
    expect(policyStateOf(rows, null)).toBe("customized");
    expect(policyStateOf(rows, "cch_tb")).toBe("restricted");
  });

  it("answers each side from its own rows", () => {
    expect(policyStateOf(rows, "cch_yes")).toBeNull();
    expect(policyStateOf([{ churchId: null, state: "restricted" }], null)).toBe("restricted");
  });

  it("says nothing when nobody set the rule", () => {
    expect(policyStateOf([], null)).toBeNull();
    expect(policyStateOf([{ churchId: "cch_tb", state: "customized" }], null)).toBeNull();
  });
});

describe("the desk in a shared organization", () => {
  it("opens the daughter church's event from the mother church", async () => {
    const snapshot = await loadAttendance("evt_yes_01", "cch_tb");
    expect(snapshot.event?.title).toBe("Youth Service");
  });

  it("files the check-in under the church that ran the event", async () => {
    const result = await markPresent({
      eventId: "evt_yes_01",
      memberRef: "CCOS-2026-00001",
      memberName: "Abigail Abad",
      method: "manual",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(result.ok).toBe(true);
    const saved = await client.execute(`SELECT church_id, member_name FROM event_checkins`);
    // Filed in Yes Team, the church whose service it was - not the open portal.
    expect(saved.rows[0]?.["church_id"]).toBe("cch_yes");
    expect(saved.rows[0]?.["member_name"]).toBe("Abigail Abad");
  });

  it("finds a daughter church member's pass at the mother church", async () => {
    const issued = await ensurePermanentPass("mem_yes_001");
    expect(issued).not.toBeNull();

    const scan = await resolveMemberScan(issued!.payload, "cch_tb", ["cch_tb", "cch_yes"]);
    expect(scan.kind).toBe("matched");
    // Her own number and her own church, even though another church scanned.
    expect(scan.match?.churchId).toBe("cch_yes");
    expect(scan.match?.name).toBe("Abigail Abad");
  });

  it("receives that pass from a church outside the organization as a visitor", async () => {
    const issued = await ensurePermanentPass("mem_yes_001");
    const scan = await resolveMemberScan(issued!.payload, "cch_far", ["cch_far"]);
    // The card is real, so the person at the door is received - as a guest, on
    // their own roll, and never as one of this church's members.
    expect(scan.kind).toBe("visitor");
    expect(scan.match?.churchId).toBe("cch_yes");
  });

  it("prefers the scanning church's own record when a person holds both rolls", async () => {
    // The same person on both rolls: the open church's number answers first.
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_twin", "cch_yes", "CCOS-2026-00099", "Joyful", "Papilla", "active", "2026-01-04T00:00:00.000Z"],
    );
    // Asking for The Blessed Church's pass creates the one global identity, and
    // the second roll row is then the same person - which is what verified
    // linking does in the console.
    const issued = await ensurePermanentPass("mem_tb_001");
    expect(issued).not.toBeNull();
    await insert(
      `UPDATE church_members SET global_person_id = (SELECT global_person_id FROM church_members WHERE id = 'mem_tb_001') WHERE id = 'mem_yes_twin'`,
      [],
    );

    const scan = await resolveMemberScan(issued!.payload, "cch_yes", ["cch_yes", "cch_tb"]);
    expect(scan.match?.churchId).toBe("cch_yes");
    expect(scan.match?.memberNo).toBe("CCOS-2026-00099");
  });
});

// A check-in belongs to the roll its person is on, not to the church that ran
// the event. Without that, a daughter member present at the mother church's
// service was written down under the mother church with her number standing in
// for her name, and she never left the missing list because her roll row still
// had no matching arrival.
describe("a check-in that spans two rolls", () => {
  const roll = [
    { memberNo: "CCOS-2026-00001", name: "Joyful Papilla", churchId: "cch_tb", church: "The Blessed Church" },
    { memberNo: "CCOS-2026-00001", name: "Abigail Abad", churchId: "cch_yes", church: "Yes Team" },
  ];

  /**
   * Abigail's permanent pass. Both churches print CCOS-2026-00001, so a bare
   * number typed at the mother church correctly answers with the mother church's
   * own person - the pass is what identifies her, which is the whole point of a
   * global QR that does not depend on the church.
   */
  async function abigailPass(): Promise<string> {
    const issued = await ensurePermanentPass("mem_yes_001");
    return issued!.payload;
  }

  it("is filed against the roll the person is really on", async () => {
    const result = await markPresent({
      eventId: "evt_yes_01",
      memberRef: await abigailPass(),
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    expect(result.ok).toBe(true);

    const saved = await client.execute(
      `SELECT church_id, member_church_id, member_name FROM event_checkins`,
    );
    // The event ran at Yes Team, and the person is on Yes Team's roll.
    expect(saved.rows[0]?.["church_id"]).toBe("cch_yes");
    expect(saved.rows[0]?.["member_church_id"]).toBe("cch_yes");
    // Her real name, taken from the pass - not her number standing in for it.
    expect(saved.rows[0]?.["member_name"]).toBe("Abigail Abad");
  });

  it("takes the right person off the missing list", async () => {
    await markPresent({
      eventId: "evt_yes_01",
      memberRef: await abigailPass(),
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    const snapshot = await loadAttendance("evt_yes_01", "cch_tb");
    // Both rolls carry the same number; only Abigail was marked present, so the
    // mother church's own 00001 is still the one missing.
    const stillMissing = missingFromRoll(roll, snapshot.checkins);
    expect(stillMissing.missing.map((person) => person.name)).toEqual(["Joyful Papilla"]);
  });

  it("finds a typed number that only the sister church holds, and keeps the name", async () => {
    // A number that exists on the daughter's roll alone. Typing it at the mother
    // church must find her there, or the number is written down as her name.
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, ministry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_002", "cch_yes", "CCOS-2026-00002", "Grace", "Abad", "Youth", "active", "2026-01-05T00:00:00.000Z"],
    );

    const result = await markPresent({
      eventId: "evt_yes_01",
      memberRef: "CCOS-2026-00002",
      method: "manual",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    expect(result.ok).toBe(true);

    const saved = await client.execute(`SELECT member_name, member_church_id FROM event_checkins`);
    expect(saved.rows[0]?.["member_name"]).toBe("Grace Abad");
    expect(saved.rows[0]?.["member_church_id"]).toBe("cch_yes");
  });

  it("lets two churches' same number both be present at one shared service", async () => {
    // The live rule, exactly as db/changes/20261239 put it in place. The old
    // unique index on (event_id, member_no) would refuse the second person.
    await client.execute(
      `CREATE UNIQUE INDEX event_checkins_event_member_church_idx
         ON event_checkins (event_id, member_no, COALESCE(member_church_id, ''))`,
    );

    // The mother church's own 00001, by typed number: her own roll answers.
    const mother = await markPresent({
      eventId: "evt_yes_01",
      memberRef: "CCOS-2026-00001",
      method: "manual",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    // The daughter's 00001, by her pass.
    const daughter = await markPresent({
      eventId: "evt_yes_01",
      memberRef: await abigailPass(),
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(mother.ok).toBe(true);
    expect(daughter.ok).toBe(true);
    const saved = await client.execute(
      `SELECT member_church_id, member_name FROM event_checkins ORDER BY member_church_id`,
    );
    expect(saved.rows.map((row) => row["member_church_id"])).toEqual(["cch_tb", "cch_yes"]);
  });

  it("still refuses the same person twice at one event", async () => {
    const pass = await abigailPass();
    const first = await markPresent({
      eventId: "evt_yes_01",
      memberRef: pass,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });
    const second = await markPresent({
      eventId: "evt_yes_01",
      memberRef: pass,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toContain("already marked present");
  });
});

describe("how active a person is", () => {
  it("counts from their own roll only, never a sister's", async () => {
    const issued = await ensurePermanentPass("mem_yes_001");
    await markPresent({
      eventId: "evt_yes_01",
      memberRef: issued!.payload,
      method: "qr-scan",
      actorRole: "usher",
      churchId: "cch_tb",
    });

    // Both churches print CCOS-2026-00001. Only the daughter's person attended.
    const daughter = await findMemberByNo("CCOS-2026-00001", "cch_yes");
    expect(daughter?.firstName).toBe("Abigail");
    expect(daughter?.attendanceCount).toBe(1);

    const mother = await findMemberByNo("CCOS-2026-00001", "cch_tb");
    expect(mother?.firstName).toBe("Joyful");
    expect(mother?.attendanceCount).toBe(0);
  });

  it("says plainly when somebody has never been marked present", async () => {
    const fresh = await findMemberByNo("CCOS-2026-00001", "cch_tb");
    expect(fresh?.attendanceCount).toBe(0);
    expect(fresh?.lastPresentAt).toBeUndefined();
  });

  it("answers with the open church's own roll before a sister's", async () => {
    // Two different people hold the same number in the two churches; asking
    // from each church must name its own.
    const fromMother = await findMemberByNo("CCOS-2026-00001", "cch_tb");
    const fromDaughter = await findMemberByNo("CCOS-2026-00001", "cch_yes");
    expect(fromMother?.churchId).toBe("cch_tb");
    expect(fromDaughter?.churchId).toBe("cch_yes");
  });

  it("still finds a sister church's member when the open church has no such number", async () => {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ["mem_yes_003", "cch_yes", "CCOS-2026-00077", "Ruth", "Abad", "active", "2026-01-06T00:00:00.000Z"],
    );
    const found = await findMemberByNo("CCOS-2026-00077", "cch_tb");
    expect(found).toBeDefined();
    expect(found?.firstName).toBe("Ruth");
    expect(found?.churchId).toBe("cch_yes");
  });

  it("never reaches a church outside the organization", async () => {
    // Faraway Chapel shares no rule with the two; a number that only exists in
    // the organization must not resolve there.
    const found = await findMemberByNo("CCOS-2026-00001", "cch_far");
    expect(found).toBeUndefined();
  });
});
