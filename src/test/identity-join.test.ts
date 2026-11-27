import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { mergeRollSplit, mergeSummary, type RollRow } from "@/features/organization/record-ownership";
import { readGlobalRegistry } from "@/features/membership/global-registry.server";
import {
  adoptLinkedRecords,
  effectiveIdentitiesOf,
  ensureMemberIdentity,
  loadIdentity,
} from "@/features/membership/member-identity.server";

// One human being, two churches — the case the Admins board shows as two seats
// and the roll used to show as two members.
//
// The live pair this was written against: Joyful Papilla is the admin of The
// Blessed Church and of Yes Team. Both churches hold `CCOS-2026-00001` for her,
// both records carry the same address, and her two identities were already
// joined. She still appeared twice, and her card was refused at one of her own
// churches' doors, because joining the identity moved nothing else: the roll row
// and the pass kept pointing at the identity that had just been retired.

const PAPILLA = "per_mem_yesteam_001";
const PAPILLA_OLD = "per_mem_tbchurch_001";

const motherRow = (over: Partial<RollRow> = {}): RollRow => ({
  id: "mem_tbchurch_001",
  permanentMemberNo: "CCOS-2026-00001",
  globalPersonId: PAPILLA,
  email: "papillajoyful@gmail.com",
  firstName: "Joyful",
  lastName: "Papilla",
  status: "active",
  ...over,
});

const daughterRow = (over: Partial<RollRow> = {}): RollRow => ({
  id: "mem_yesteam_001",
  permanentMemberNo: "CCOS-2026-00001",
  globalPersonId: PAPILLA,
  email: "papillajoyful@gmail.com",
  firstName: "Joyful",
  lastName: "Papilla",
  status: "active",
  ...over,
});

describe("who is already on the roll", () => {
  it("keeps one person once when both churches hold the same human", () => {
    const split = mergeRollSplit({
      mother: [motherRow()],
      daughter: [daughterRow()],
      folded: new Map(),
    });
    expect(split.alreadyHere).toHaveLength(1);
    expect(split.moving).toHaveLength(0);
    expect(split.alreadyHere[0]?.motherNo).toBe("CCOS-2026-00001");
  });

  it("finds the same human through a joined identity, which is the live case", () => {
    // The Blessed Church's row still names the retired identity. Folding is what
    // tells the merge these two are one person rather than two members.
    const split = mergeRollSplit({
      mother: [motherRow({ globalPersonId: PAPILLA_OLD })],
      daughter: [daughterRow()],
      folded: new Map([[PAPILLA_OLD, PAPILLA]]),
    });
    expect(split.alreadyHere).toHaveLength(1);
    expect(split.moving).toHaveLength(0);
  });

  it("moves a different person who happens to share an address", () => {
    const split = mergeRollSplit({
      mother: [motherRow({ globalPersonId: "per_other" })],
      daughter: [daughterRow()],
      folded: new Map(),
    });
    // She moves — but the office is told, so the pair can be joined by hand.
    expect(split.moving).toHaveLength(1);
    expect(split.sameAddress).toEqual(["Joyful Papilla"]);
  });

  it("never guesses from a name alone", () => {
    const split = mergeRollSplit({
      mother: [motherRow({ globalPersonId: "per_other", email: "someone@else.com" })],
      daughter: [daughterRow({ email: "joyful@another.com" })],
      folded: new Map(),
    });
    expect(split.moving).toHaveLength(1);
    expect(split.sameAddress).toEqual([]);
  });

  it("matches an address regardless of case and padding", () => {
    const split = mergeRollSplit({
      mother: [motherRow({ globalPersonId: "per_other", email: "  Joyful@Example.COM " })],
      daughter: [daughterRow({ email: "joyful@example.com" })],
      folded: new Map(),
    });
    expect(split.sameAddress).toEqual(["Joyful Papilla"]);
  });

  it("leaves a row an earlier merge already folded", () => {
    const split = mergeRollSplit({
      mother: [motherRow()],
      daughter: [daughterRow({ status: "archived" })],
      folded: new Map(),
    });
    expect(split.moving).toHaveLength(0);
    expect(split.alreadyHere).toHaveLength(0);
  });

  it("still moves a legacy row that has no identity yet", () => {
    const split = mergeRollSplit({
      mother: [motherRow()],
      daughter: [daughterRow({ globalPersonId: null })],
      folded: new Map(),
    });
    expect(split.moving).toHaveLength(1);
  });
});

describe("the sentence after a merge", () => {
  it("says a person was kept once, not added twice", () => {
    const text = mergeSummary({
      daughterName: "Yes Team",
      motherName: "The Blessed Church",
      members: 15,
      kept: 13,
      moved: 2,
      folded: 1,
    });
    expect(text).toContain("1 person was already on The Blessed Church's roll");
    expect(text).toContain("kept once rather than added twice");
  });

  it("names the records the office has to decide about", () => {
    const text = mergeSummary({
      daughterName: "Yes Team",
      motherName: "The Blessed Church",
      members: 2,
      kept: 2,
      moved: 0,
      sameAddress: ["Joyful Papilla"],
    });
    expect(text).toContain("Joyful Papilla share an address");
    expect(text).toContain("join them if they are the same person");
  });

  it("says nothing was added twice when everybody is already there", () => {
    const text = mergeSummary({
      daughterName: "Yes Team",
      motherName: "The Blessed Church",
      members: 15,
      kept: 0,
      moved: 0,
      folded: 15,
    });
    expect(text).toContain("nobody was added twice");
  });

  it("still says nothing changed when nothing did", () => {
    const text = mergeSummary({
      daughterName: "Yes Team",
      motherName: "The Blessed Church",
      members: 4,
      kept: 4,
      moved: 0,
    });
    expect(text).toContain("none changed");
    expect(text).not.toContain("already on");
  });
});

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["member_identities", schema.memberIdentities],
  ["church_members", schema.churchMembers],
  ["member_qr_tokens", schema.memberQrTokens],
  ["member_affiliations", schema.memberAffiliations],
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

async function seedIdentity(id: string, mergedIntoId: string | null = null) {
  await client.execute({
    sql: "INSERT INTO member_identities (id, status, merged_into_id) VALUES (?, ?, ?)",
    args: [id, mergedIntoId ? "merged" : "active", mergedIntoId],
  });
}

async function seedRoll(input: {
  id: string;
  churchId: string;
  memberNo: string;
  identityId: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  status?: string;
}) {
  await client.execute({
    sql: `INSERT INTO church_members (id, church_id, permanent_member_no, global_person_id, first_name, last_name, email, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      input.id,
      input.churchId,
      input.memberNo,
      input.identityId,
      input.firstName ?? "Joyful",
      input.lastName ?? "Papilla",
      input.email ?? "papillajoyful@gmail.com",
      input.status ?? "active",
      "2026-01-01T00:00:00.000Z",
    ],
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

async function seedTheLivePair() {
  await seedChurch("cch_yesteam_03", "Youth and Empowered Soulwinning Team");
  await seedChurch("cch_tbchurch_03", "The Blessed Church");
  await seedIdentity(PAPILLA);
  await seedIdentity(PAPILLA_OLD, PAPILLA);
  await seedRoll({
    id: "mem_yesteam_001",
    churchId: "cch_yesteam_03",
    memberNo: "CCOS-2026-00001",
    identityId: PAPILLA,
  });
  await seedRoll({
    id: "mem_tbchurch_001",
    churchId: "cch_tbchurch_03",
    memberNo: "CCOS-2026-00001",
    identityId: PAPILLA_OLD,
  });
}

describe("joining two records into one person", () => {
  it("carries the roll rows across instead of leaving them on a retired identity", async () => {
    await seedTheLivePair();
    const moved = await adoptLinkedRecords(PAPILLA_OLD, PAPILLA);
    expect(moved.rolls).toBe(1);

    const rows = await client.execute(
      "SELECT id, global_person_id FROM church_members ORDER BY id",
    );
    for (const row of rows.rows) expect(row["global_person_id"]).toBe(PAPILLA);
  });

  it("carries the printed passes across, so a card in hand keeps working", async () => {
    await seedTheLivePair();
    await client.execute({
      sql: "INSERT INTO member_qr_tokens (id, token_hash, identity_id, status) VALUES (?, ?, ?, ?)",
      args: ["qr_old", "hash-old", PAPILLA_OLD, "active"],
    });

    const moved = await adoptLinkedRecords(PAPILLA_OLD, PAPILLA);
    expect(moved.passes).toBe(1);
    const pass = await client.execute("SELECT identity_id FROM member_qr_tokens WHERE id = 'qr_old'");
    expect(pass.rows[0]?.["identity_id"]).toBe(PAPILLA);
  });

  it("gives both of one person's rows the same permanent pass", async () => {
    await seedTheLivePair();
    await adoptLinkedRecords(PAPILLA_OLD, PAPILLA);

    // Either roll row of the same human answers with the surviving identity, so
    // there is one card per person rather than one per church record.
    const fromMother = await ensureMemberIdentity("mem_tbchurch_001");
    const fromDaughter = await ensureMemberIdentity("mem_yesteam_001");
    expect(fromMother?.id).toBe(PAPILLA);
    expect(fromDaughter?.id).toBe(PAPILLA);
  });

  it("folds a chain of links onto the person at the end of it", async () => {
    await seedIdentity("per_a");
    await seedIdentity("per_b", "per_a");
    await seedIdentity("per_c", "per_b");

    const folded = await effectiveIdentitiesOf(["per_a", "per_b", "per_c", "per_unknown"]);
    expect(folded.get("per_b")).toBe("per_a");
    expect(folded.get("per_c")).toBe("per_a");
    expect(folded.get("per_unknown")).toBe("per_unknown");
  });

  it("answers a scan with the surviving person", async () => {
    await seedTheLivePair();
    await adoptLinkedRecords(PAPILLA_OLD, PAPILLA);
    const identity = await loadIdentity(PAPILLA_OLD);
    expect(identity?.id).toBe(PAPILLA);
  });
});

describe("the register shows one person, not two", () => {
  it("lists a joined pair as one person holding two churches", async () => {
    await seedTheLivePair();
    await adoptLinkedRecords(PAPILLA_OLD, PAPILLA);

    const people = await readGlobalRegistry();
    const joyful = people.filter((row) => row.displayName.includes("Papilla"));
    expect(joyful).toHaveLength(1);
    expect(joyful[0]?.churches.map((church) => church.name).sort()).toEqual([
      "The Blessed Church",
      "Youth and Empowered Soulwinning Team",
    ]);
  });

  it("still folds a pair whose records were never carried across", async () => {
    // The state the live database was in: the identities are joined but the row
    // still names the retired identity. It must not show as a second person.
    await seedTheLivePair();
    const people = await readGlobalRegistry();
    const joyful = people.filter((row) => row.displayName.includes("Papilla"));
    expect(joyful).toHaveLength(1);
  });

  it("keeps two different people apart", async () => {
    await seedChurch("cch_yesteam_03", "Yes Team");
    await seedChurch("cch_tbchurch_03", "The Blessed Church");
    await seedIdentity("per_one");
    await seedIdentity("per_two");
    await seedRoll({
      id: "mem_yesteam_001",
      churchId: "cch_yesteam_03",
      memberNo: "CCOS-2026-00001",
      identityId: "per_one",
    });
    await seedRoll({
      id: "mem_tbchurch_001",
      churchId: "cch_tbchurch_03",
      memberNo: "CCOS-2026-00001",
      identityId: "per_two",
      firstName: "Abigail",
      lastName: "Abad",
    });

    const people = await readGlobalRegistry();
    expect(people).toHaveLength(2);
  });
});
