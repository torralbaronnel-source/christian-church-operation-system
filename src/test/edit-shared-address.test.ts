import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { vi } from "vitest";
import { updateMember } from "@/features/membership/membership.server";
import { mergeSummary } from "@/features/organization/record-ownership";

// Stopping a twin before it is made.
//
// Creating a record already names an address that sits on another church's roll.
// Editing did not: a person could change their address to the one already used by
// their other-church record — or by their own duplicate on the same roll — and the
// system said nothing, which is how two records for one human survive. The platform
// still never joins records on an address alone: it names the other record and
// leaves the decision to the office.
//
// The warning is never a block, because a family legitimately shares one inbox.

// The open church comes from the session in production; here it is the id the
// caller names, so the rule under test is the membership one.
vi.mock("@/lib/tenant.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tenant.server")>();
  return {
    ...actual,
    resolveTenant: async (churchId?: string | null) => ({
      church: {
        id: churchId ?? "cch_tbchurch_03",
        slug: "blessed",
        name: "The Blessed Church",
      },
    }),
  };
});

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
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

const db = () => drizzle(client) as never;

async function seedChurch(id: string, name: string) {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name) VALUES (?, ?, ?)",
    args: [id, id.replace("cch_", ""), name],
  });
}

async function seedMember(input: {
  id: string;
  churchId: string;
  memberNo: string;
  firstName: string;
  lastName: string;
  email: string;
  status?: string;
}) {
  await client.execute({
    sql: `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      input.id,
      input.churchId,
      input.memberNo,
      input.firstName,
      input.lastName,
      input.email,
      input.status ?? "active",
      "2026-01-01T00:00:00.000Z",
    ],
  });
}

/** The live pair: one woman, two church records, one address. */
async function seedTheLivePair() {
  await seedChurch("cch_yesteam_03", "Youth and Empowered Soulwinning Team");
  await seedChurch("cch_tbchurch_03", "The Blessed Church");
  await seedMember({
    id: "mem_tbchurch_001",
    churchId: "cch_tbchurch_03",
    memberNo: "CCOS-2026-00001",
    firstName: "Joyful",
    lastName: "Papilla",
    email: "papillajoyful@gmail.com",
  });
  await seedMember({
    id: "mem_yesteam_002",
    churchId: "cch_yesteam_03",
    memberNo: "CCOS-2026-00002",
    firstName: "Paul",
    lastName: "Papilla",
    email: "jhonpaulpapilla@gmail.com",
  });
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(db());
});

afterEach(() => {
  client.close();
  vi.clearAllMocks();
});

describe("editing an address that is already in use", () => {
  it("names the record on another church's roll instead of staying silent", async () => {
    await seedTheLivePair();
    const result = await updateMember(
      "mem_yesteam_002",
      { email: "papillajoyful@gmail.com" },
      "church-admin",
      "cch_yesteam_03",
    );

    expect(result.ok).toBe(true);
    expect(result.ok && result.warning).toContain("papillajoyful@gmail.com is already on The Blessed Church's roll");
    expect(result.ok && result.warning).toContain("(Joyful Papilla)");
    expect(result.ok && result.warning).toContain("Global Registry");
  });

  it("saves anyway: a family shares one inbox", async () => {
    await seedTheLivePair();
    const result = await updateMember(
      "mem_yesteam_002",
      { email: "papillajoyful@gmail.com" },
      "church-admin",
      "cch_yesteam_03",
    );

    expect(result.ok).toBe(true);
    const stored = await client.execute(
      "SELECT email FROM church_members WHERE id = 'mem_yesteam_002'",
    );
    expect(stored.rows[0]?.["email"]).toBe("papillajoyful@gmail.com");
  });

  it("catches the same person typed twice into one church", async () => {
    await seedTheLivePair();
    await seedMember({
      id: "mem_yesteam_016",
      churchId: "cch_yesteam_03",
      memberNo: "CCOS-2026-00016",
      firstName: "Joy",
      lastName: "Papilla",
      email: "joy.other@example.com",
    });

    const result = await updateMember(
      "mem_yesteam_016",
      { email: "jhonpaulpapilla@gmail.com" },
      "church-admin",
      "cch_yesteam_03",
    );

    expect(result.ok).toBe(true);
    expect(result.ok && result.warning).toContain("on this church's roll already uses");
    expect(result.ok && result.warning).toContain("Paul Papilla");
  });

  it("never matches the record against itself", async () => {
    await seedTheLivePair();
    const result = await updateMember(
      "mem_tbchurch_001",
      { email: "papillajoyful@gmail.com", phone: "09170000000" },
      "church-admin",
      "cch_tbchurch_03",
    );

    expect(result.ok).toBe(true);
    const warning = result.ok ? (result.warning ?? "") : "";
    expect(warning).not.toContain("already uses");
    expect(warning).not.toContain("is already on");
  });

  it("says nothing when the address is free", async () => {
    await seedTheLivePair();
    const result = await updateMember(
      "mem_yesteam_002",
      { email: "brand.new@example.com" },
      "church-admin",
      "cch_yesteam_03",
    );

    expect(result.ok).toBe(true);
    const warning = result.ok ? (result.warning ?? "") : "";
    expect(warning).not.toContain("Global Registry");
  });
});

describe("the sentence after the merge that actually ran", () => {
  it("does not claim everybody was already here when 14 people moved", () => {
    // The live run: 15 on the daughter's roll, 14 moved keeping their numbers, and
    // Joyful — already on the mother's roll — kept once. The old wording read
    // `moved` alone and announced "all of them are already on ... roll".
    const text = mergeSummary({
      daughterName: "Youth and Empowered Soulwinning Team",
      motherName: "JCFBCHURCH",
      members: 15,
      kept: 14,
      moved: 0,
      folded: 1,
    });

    expect(text).toContain("14 members moved into JCFBCHURCH");
    expect(text).toContain("none changed");
    expect(text).toContain("1 person was already on JCFBCHURCH's roll");
    expect(text).not.toContain("all of them are already on");
  });
});
