// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import { SignJWT } from "jose";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { hubSeatsSchema, orderHubSeats, continueSeatId, openedLine } from "@/lib/auth-directory";

// The Church Hub: the lobby between a password and a church portal.
//
// Three things are pinned here, because each one is a way the Hub could be wrong:
//
// 1. **The ticket gate** — an empty or forged ticket must not produce a list.
// 2. **The order** — a mother church first, then by name, never reshuffled.
// 3. **The read** — the mother comes from `church_relationships`, never from the
//    request, and a suspended seat is not offered.
//
// The read runs against a real in-memory database built from `src/lib/schema.ts`,
// so a column renamed in the schema breaks this test instead of production.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  updateWorkosUserProfile: vi.fn(),
  createWorkosOrganization: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/lib/credential-email.server", () => ({ sendPortalWelcomeEmail: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const EMAIL = "papillajoyful@example.test";
const WORKOS_ID = "user_joyful_one_login";

const MOTHER = { id: "cch_tbchurch_03", slug: "jcfbchurch", name: "The Blessed Church" };
const DAUGHTER = { id: "cch_yesteam_03", slug: "yesteam", name: "Yes Team" };
const STRANGER = { id: "cch_other_04", slug: "other", name: "Another Church" };

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["people", schema.people],
  ["church_auth_sessions", schema.churchAuthSessions],
  ["church_relationships", schema.churchRelationships],
];

let client: Client;

async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{ name: string; dataType: string }>;
  const definitions = columns.map((column) => {
    const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function addChurch(church: { id: string; slug: string; name: string }, status = "active") {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)",
    args: [church.id, church.slug, church.name, status],
  });
}

/** One seat: the person row the seat list reads, keyed by address. */
async function addSeat(params: { id: string; church: { id: string }; status?: string; email?: string }) {
  await client.execute({
    sql: "INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [
      params.id,
      params.church.id,
      WORKOS_ID,
      "Joyful Papilla",
      params.email ?? EMAIL,
      "church-admin",
      params.status ?? "active",
    ],
  });
}

/** The stored mother link, exactly as the Organization screen writes it. */
async function addMotherLink(parentChurchId: string, childChurchId: string, status = "active") {
  await client.execute({
    sql: "INSERT INTO church_relationships (id, parent_church_id, child_church_id, relationship_type, status) VALUES (?, ?, ?, ?, ?)",
    args: [`rel_${parentChurchId}_${childChurchId}`, parentChurchId, childChurchId, "mother-daughter", status],
  });
}

/** One session row, which is what "last opened" is read from. */
async function addSession(churchId: string, createdAt: string) {
  await client.execute({
    sql: "INSERT INTO church_auth_sessions (id, church_id, person_id, workos_user_id, expires_at, is_platform, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [`ses_${churchId}_${createdAt}`, churchId, "ppl_any", WORKOS_ID, 9_999_999_999, 0, createdAt],
  });
}

beforeEach(async () => {
  vi.resetAllMocks();
  process.env["CCOS_SESSION_SECRET"] = "test-secret-for-the-church-hub";
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
});

afterEach(() => {
  vi.clearAllMocks();
  client.close();
});

describe("the ticket gate", () => {
  it("accepts a ticket and nothing else", () => {
    expect(hubSeatsSchema.safeParse({ ticket: "a.b.c" }).success).toBe(true);
  });

  it("refuses a missing, empty or oversized ticket", () => {
    expect(hubSeatsSchema.safeParse({}).success).toBe(false);
    expect(hubSeatsSchema.safeParse({ ticket: "" }).success).toBe(false);
    expect(hubSeatsSchema.safeParse({ ticket: "x".repeat(4097) }).success).toBe(false);
  });

  it("refuses a ticket carrying anything else along", () => {
    // A body that also names a church must not smuggle a choice past the gate:
    // the schema keeps unknown keys out of reach of the route.
    const parsed = hubSeatsSchema.safeParse({ ticket: "a.b.c", churchId: "cch_somewhere" });
    expect(parsed.success && "churchId" in (parsed.data as object)).toBe(false);
  });
});

describe("the Hub order", () => {
  const seat = (name: string, isMother: boolean) => ({ name, isMother });

  it("puts a mother church first even when it sorts last by name", () => {
    const ordered = orderHubSeats([seat("Yes Team", false), seat("The Blessed Church", true)]);
    expect(ordered.map((row) => row.name)).toEqual(["The Blessed Church", "Yes Team"]);
  });

  it("orders the rest by name, so a reload cannot reshuffle the cards", () => {
    const ordered = orderHubSeats([seat("Yes Team", false), seat("Another Church", false), seat("Zion", false)]);
    expect(ordered.map((row) => row.name)).toEqual(["Another Church", "Yes Team", "Zion"]);
  });

  it("keeps two mothers together at the top", () => {
    const ordered = orderHubSeats([seat("Yes Team", false), seat("Zion", true), seat("Another Church", true)]);
    expect(ordered.map((row) => row.name)).toEqual(["Another Church", "Zion", "Yes Team"]);
  });

  it("leaves the caller's array alone", () => {
    const given = [seat("Yes Team", false), seat("The Blessed Church", true)];
    orderHubSeats(given);
    expect(given.map((row) => row.name)).toEqual(["Yes Team", "The Blessed Church"]);
  });
});

describe("the Hub read", () => {
  /** Loaded late so the module mocks above are in place before it resolves. */
  async function hubSeatsFor(workosUserId: string, email: string) {
    const { hubSeatsFor: read } = await import("@/lib/auth-session.server");
    return read(workosUserId, email);
  }

  it("lists both seats, mother first, with the stored link deciding which is mother", async () => {
    await addChurch(MOTHER);
    await addChurch(DAUGHTER);
    await addSeat({ id: "ppl_mother", church: MOTHER });
    await addSeat({ id: "ppl_daughter", church: DAUGHTER });
    await addMotherLink(MOTHER.id, DAUGHTER.id);
    await addSession(MOTHER.id, "2026-01-10 08:00:00");

    const seats = await hubSeatsFor(WORKOS_ID, EMAIL);

    expect(seats.map((row) => row.churchId)).toEqual([MOTHER.id, DAUGHTER.id]);
    expect(seats.map((row) => row.isMother)).toEqual([true, false]);
    expect(seats[0]!.lastOpenedAt).toBe("2026-01-10 08:00:00");
    // Never opened: a null, not a guessed date.
    expect(seats[1]!.lastOpenedAt).toBeNull();
    expect(seats[0]!.domain).toBe("jcfbchurch.coss.life");
  });

  it("badges nobody as mother when the link was ended", async () => {
    await addChurch(MOTHER);
    await addChurch(DAUGHTER);
    await addSeat({ id: "ppl_mother", church: MOTHER });
    await addSeat({ id: "ppl_daughter", church: DAUGHTER });
    await addMotherLink(MOTHER.id, DAUGHTER.id, "ended");

    const seats = await hubSeatsFor(WORKOS_ID, EMAIL);

    expect(seats).toHaveLength(2);
    expect(seats.every((row) => !row.isMother)).toBe(true);
    // Alphabetical, since neither is a mother.
    expect(seats.map((row) => row.name)).toEqual(["The Blessed Church", "Yes Team"]);
  });

  it("never offers a church where the seat was suspended", async () => {
    await addChurch(MOTHER);
    await addChurch(STRANGER);
    await addSeat({ id: "ppl_mother", church: MOTHER });
    await addSeat({ id: "ppl_stranger", church: STRANGER, status: "suspended" });

    const seats = await hubSeatsFor(WORKOS_ID, EMAIL);

    expect(seats.map((row) => row.churchId)).toEqual([MOTHER.id]);
  });

  it("answers an empty list, not an error, when no seat is left", async () => {
    await addChurch(MOTHER);

    expect(await hubSeatsFor(WORKOS_ID, EMAIL)).toEqual([]);
  });

  it("lists nothing for a suspended church, even with an active person row", async () => {
    await addChurch(MOTHER, "suspended");
    await addSeat({ id: "ppl_mother", church: MOTHER });

    expect(await hubSeatsFor(WORKOS_ID, EMAIL)).toEqual([]);
  });
});

describe("the ticket itself", () => {
  async function issueFor(workosUserId: string, email: string) {
    const { issueSelectionTicket } = await import("@/lib/auth-session.server");
    return issueSelectionTicket(workosUserId, email);
  }

  async function readTicket(token: string) {
    const { readSelectionTicket } = await import("@/lib/auth-session.server");
    return readSelectionTicket(token);
  }

  it("reads back the identity a real ticket was issued for", async () => {
    const ticket = await issueFor(WORKOS_ID, "PapillaJoyful@Example.Test");
    expect(await readTicket(ticket)).toEqual({ workosUserId: WORKOS_ID, email: EMAIL });
  });

  it("refuses junk instead of throwing", async () => {
    expect(await readTicket("not-a-jwt")).toBeNull();
    expect(await readTicket("")).toBeNull();
  });

  it("refuses a token minted for a different purpose", async () => {
    // A pass for the wrong audience is the shape a stolen token would arrive in:
    // it must not be spendable on the Hub.
    const forged = await new SignJWT({ email: EMAIL, purpose: "church-selection" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(WORKOS_ID)
      .setIssuer("ccos")
      .setAudience("church-portal")
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
      .sign(new TextEncoder().encode(process.env["CCOS_SESSION_SECRET"]!));
    expect(await readTicket(forged)).toBeNull();
  });
});

describe("where you were, and when", () => {
  // Phase 5 of `docs/church-hub.md`. The Hub card and the mid-session switcher need
  // the same two answers — is this church the mother, and when was it last opened —
  // so both read these rules instead of each keeping a copy. A copy is how one
  // screen ends up saying "Opened yesterday" while the other says nothing.
  const seat = (churchId: string, lastOpenedAt: string | null, isMother = false) => ({
    churchId, name: churchId, slug: churchId, roleTitle: "Member", roleSlug: "member",
    logoUrl: null, domain: null, isActive: false, isMother, lastOpenedAt,
  });

  it("says nothing rather than a wrong date for a stamp it cannot read", () => {
    expect(openedLine(null)).toBe("");
    expect(openedLine("not a timestamp")).toBe("");
  });

  it("reads today, yesterday, days and months", () => {
    const day = 86_400_000;
    const stamp = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
    expect(openedLine(stamp(60_000))).toBe("Opened today");
    expect(openedLine(stamp(day + 60_000))).toBe("Opened yesterday");
    expect(openedLine(stamp(5 * day))).toBe("Opened 5 days ago");
    expect(openedLine(stamp(45 * day))).toBe("Opened last month");
    expect(openedLine(stamp(200 * day))).toBe("Opened 6 months ago");
  });

  it("reads SQLite's own timestamp format, not just ISO", () => {
    // `current_timestamp` writes "YYYY-MM-DD HH:MM:SS" with no zone, in UTC. Reading
    // that as local time would be wrong by hours, and near midnight by a whole day.
    const at = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
    expect(openedLine(at)).toBe("Opened 3 days ago");
  });

  it("points Continue at the church opened most recently", () => {
    const seats = [seat("cch_a", "2026-01-10 08:00:00"), seat("cch_b", "2026-03-04 09:00:00")];
    expect(continueSeatId(seats)).toBe("cch_b");
  });

  it("never points Continue at the church already open", () => {
    const seats = [seat("cch_open", "2026-03-04 09:00:00"), seat("cch_other", "2026-01-10 08:00:00")];
    expect(continueSeatId(seats, "cch_open")).toBe("cch_other");
  });

  it("offers no Continue when the only opened church is the one already open", () => {
    const seats = [seat("cch_open", "2026-03-04 09:00:00"), seat("cch_never", null)];
    expect(continueSeatId(seats, "cch_open")).toBeNull();
  });

  it("offers no Continue to a login that never opened a church", () => {
    expect(continueSeatId([seat("cch_a", null), seat("cch_b", null)])).toBeNull();
    expect(continueSeatId([])).toBeNull();
  });

  it("ignores an unreadable stamp instead of proposing it", () => {
    expect(continueSeatId([seat("cch_a", "not a timestamp")])).toBeNull();
  });
});
