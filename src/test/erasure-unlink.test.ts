import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getActivityDb, getDb } from "@/lib/db.server";
import { anonymizeMember } from "@/features/privacy/privacy.server";
import { ERASED_MEMBER_NAME, ERASED_MEMBER_NOTE } from "@/features/privacy/privacy-directory";

// Erasing a person has to reach their way in, not only their row.
//
// The cost of getting this wrong is the worst one in the file: an erasure that
// blanks the member record while leaving the portal account alive means the
// person can still sign in to a church that believes it deleted them. The test
// therefore checks the seat and the sessions, not just the member row.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));
vi.mock("@/lib/storage.server", () => ({ deleteObject: vi.fn(), presignedGetUrl: vi.fn() }));
vi.mock("@/lib/email.server", () => ({ sendTransactionalEmail: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "Youth and Empowered Soulwinning Team" };
const MEMBER = { id: "mem_yesteam_001", no: "CCOS-2026-00001", email: "papillajoyful@example.test" };
const SEAT = { id: "ppl_yesteam_01", workosUserId: "user_01M88CPH6Y" };

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_members", schema.churchMembers],
  ["people", schema.people],
  ["church_auth_sessions", schema.churchAuthSessions],
  ["member_consent_records", schema.memberConsentRecords],
  ["data_access_logs", schema.dataAccessLogs],
];

let client: Client;

/** The empty table the shipped schema describes, every column nullable. */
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

async function rows(sql: string, args: Array<string | number | null> = []) {
  const result = await client.execute({ sql, args });
  return result.rows as unknown as Array<Record<string, string | number | null>>;
}

async function seed() {
  await insert(`INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)`, [
    CHURCH.id,
    CHURCH.slug,
    CHURCH.name,
    "active",
  ]);
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, phone,
       status, avatar_url, pastoral_notes, home_address, birthday, civil_status, family_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      MEMBER.id,
      CHURCH.id,
      MEMBER.no,
      "Joyful",
      "Papilla",
      MEMBER.email,
      "09171234567",
      "active",
      "https://files.coss.life/avatars/joy.jpg",
      "Grieving a loss.",
      "12 Sampaguita St",
      "1994-03-02",
      "married",
      "member",
    ],
  );
  // The portal seat: this is the row that lets the person sign in.
  await insert(
    `INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status, phone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [SEAT.id, CHURCH.id, SEAT.workosUserId, "Joyful Papilla", MEMBER.email, "member", "active", "09171234567"],
  );
  await insert(
    `INSERT INTO church_auth_sessions (id, church_id, person_id, workos_user_id, expires_at, is_platform)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ["ses_1", CHURCH.id, SEAT.id, SEAT.workosUserId, 9999999999, 0],
  );
  await insert(
    `INSERT INTO member_consent_records (id, church_id, member_id, person_id, consent_type, version, granted, captured_via, granted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ["cst_1", CHURCH.id, MEMBER.id, SEAT.id, "membership_onboarding", "2026.1", 1, "web_portal", "2026-01-01T00:00:00.000Z"],
  );
}

async function erase() {
  const result = await anonymizeMember({
    churchId: CHURCH.id,
    memberId: MEMBER.id,
    actorEmail: "admin@example.test",
    actorRole: "church-admin",
    reason: "Asked to be forgotten.",
  });
  if (!result.ok) throw new Error(`expected success, got: ${result.error}`);
  return result;
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  // The privacy read log lives on the activity store; in a test it is the same client.
  vi.mocked(getActivityDb).mockResolvedValue(drizzle(client, { schema }) as never);
  await seed();
});

afterEach(async () => {
  vi.clearAllMocks();
  client.close();
});

describe("erasing a member reaches their way in", () => {
  it("keeps the member number so the roll sequence has no unanswerable gap", async () => {
    const result = await erase();

    expect(result.data.memberNo).toBe(MEMBER.no);
    const [member] = await rows("SELECT permanent_member_no FROM church_members");
    expect(member?.["permanent_member_no"]).toBe(MEMBER.no);
  });

  it("blanks every field that names or contacts the person", async () => {
    await erase();

    const [member] = await rows(
      "SELECT first_name, phone, home_address, birthday, civil_status, family_role, avatar_url, pastoral_notes FROM church_members",
    );
    expect(member?.["first_name"]).toBe(ERASED_MEMBER_NAME);
    expect(member?.["phone"]).toBeNull();
    expect(member?.["home_address"]).toBeNull();
    expect(member?.["birthday"]).toBeNull();
    expect(member?.["civil_status"]).toBeNull();
    expect(member?.["family_role"]).toBeNull();
    expect(member?.["avatar_url"]).toBeNull();
    expect(member?.["pastoral_notes"]).toBe(ERASED_MEMBER_NOTE);
  });

  it("keeps the address unique without keeping the address", async () => {
    await erase();

    const [member] = await rows("SELECT email FROM church_members");
    const address = String(member?.["email"]);
    expect(address).toMatch(/^erased\+[0-9a-f]{16}@removed\.invalid$/);
    expect(address).not.toContain(MEMBER.email);
  });

  it("suspends the portal seat and cuts the identity link, so signing in stops", async () => {
    await erase();

    const [seat] = await rows("SELECT workos_user_id, status, full_name FROM people");
    expect(seat?.["workos_user_id"]).toBeNull();
    expect(seat?.["status"]).toBe("suspended");
    expect(seat?.["full_name"]).toBe(ERASED_MEMBER_NAME);
  });

  it("deletes the live sessions a signed-in person was still holding", async () => {
    expect((await rows("SELECT id FROM church_auth_sessions")).length).toBe(1);

    await erase();

    expect((await rows("SELECT id FROM church_auth_sessions")).length).toBe(0);
  });

  it("withdraws every consent that was still standing", async () => {
    await erase();

    const [consent] = await rows("SELECT revoked_at FROM member_consent_records");
    expect(consent?.["revoked_at"]).toBeTruthy();
  });

  it("writes the erasure into the access log with the reason it was asked for", async () => {
    await erase();

    const [logged] = await rows("SELECT action, resource, justification, target_member_no FROM data_access_logs");
    expect(logged?.["action"]).toBe("erase_member");
    expect(logged?.["resource"]).toBe("church_members");
    expect(logged?.["justification"]).toBe("Asked to be forgotten.");
    expect(logged?.["target_member_no"]).toBe(MEMBER.no);
  });

  it("refuses a member id that belongs to another church, and changes nothing", async () => {
    const result = await anonymizeMember({
      churchId: "cch_other_01",
      memberId: MEMBER.id,
      actorEmail: "admin@example.test",
      actorRole: "church-admin",
    });

    expect(result.ok).toBe(false);
    const [seat] = await rows("SELECT status FROM people");
    expect(seat?.["status"]).toBe("active");
    expect((await rows("SELECT id FROM church_auth_sessions")).length).toBe(1);
  });
});
