import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { listUnlinkedMembers } from "@/features/access-provisioning/provisioning.server";
import { ownsRecordOf } from "@/lib/church-scope.server";

// Who a mother church may give portal access to.
//
// The live complaint: The Blessed Church works on its daughters' rolls, but the
// "Give a member portal access" picker only ever listed its own people, so the
// daughter's members were invisible and could not be given a seat at all.
//
// Two rules are pinned here, both against a real database:
//
//   - the picker reads the roll the open church works on, and nothing beyond it
//   - the seat is filed where the person stands, so a daughter's member gets a
//     login to the daughter church, not to the mother's
//
// The second one is the lesson from the roll merge: relabelling somebody's church
// is how Yes Team's people ended up reading as The Blessed Church's.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const TB = "cch_tbchurch_03"; // The Blessed Church — the mother
const YT = "cch_yesteam_03"; // Yes Team — the daughter
const OTHER = "cch_other_03"; // another church, not in this organization
const ORG = "org_one";
const HER = "per_mem_yesteam_001";

describe("who a mother church may give portal access to", () => {
  let client: Client;

  /** Build a table from the drizzle schema, so no column name is guessed. */
  async function createTable(name: string, table: Parameters<typeof getTableColumns>[0]) {
    const columns = Object.values(getTableColumns(table)) as Array<{
      name: string;
      dataType: string;
    }>;
    const definitions = columns.map((column) => {
      const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
      return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
    });
    await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
  }

  async function createTables() {
    await createTable("churches", schema.churches);
    await createTable("organizations", schema.organizations);
    await createTable("organizational_policies", schema.organizationalPolicies);
    await createTable("church_members", schema.churchMembers);
    await createTable("people", schema.people);
    await createTable("church_relationships", schema.churchRelationships);
  }

  async function seedChurch(id: string, name: string, organizationId: string | null) {
    await client.execute({
      sql: `INSERT INTO churches (id, name, slug, status, organization_id, created_at)
            VALUES (?, ?, ?, 'active', ?, ?)`,
      args: [id, name, id.replace(/^cch_/, ""), organizationId, "2026-01-01T00:00:00.000Z"],
    });
  }

  async function seedRelation(parent: string, child: string) {
    await client.execute({
      sql: `INSERT INTO church_relationships (id, parent_church_id, child_church_id, relationship_type, status)
            VALUES (?, ?, ?, 'mother-daughter', 'active')`,
      args: [`rel_${parent}_${child}`, parent, child],
    });
  }

  type MemberSeed = {
    id: string;
    churchId: string;
    memberNo: string;
    first: string;
    last: string;
    email?: string | null;
    status?: string;
  };

  async function seedMember(row: MemberSeed) {
    await client.execute({
      sql: `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, email, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        row.id,
        row.churchId,
        row.memberNo,
        row.first,
        row.last,
        row.email ?? null,
        row.status ?? "active",
        "2026-01-01T00:00:00.000Z",
      ],
    });
  }

  async function seedPerson(id: string, churchId: string, email: string, signedIn: boolean) {
    await client.execute({
      sql: `INSERT INTO people (id, church_id, full_name, email, status, workos_user_id)
            VALUES (?, ?, ?, ?, 'active', ?)`,
      args: [id, churchId, `${churchId} person`, email, signedIn ? "user_existing" : null],
    });
  }

  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    await createTables();
    await client.execute({
      sql: `INSERT INTO organizations (id, name, governance) VALUES (?, ?, 'centralized')`,
      args: [ORG, "One Organization"],
    });
    await seedChurch(TB, "The Blessed Church", ORG);
    await seedChurch(YT, "Yes Team", ORG);
    await seedChurch(OTHER, "Another Church", null);
    await seedRelation(TB, YT);

    // The mother's own member, and two people on the daughter's roll.
    await seedMember({ id: "mem_tb_001", churchId: TB, memberNo: "CCOS-2026-00001", first: "Zoe", last: "Zulu" });
    await seedMember({
      id: "mem_yt_002",
      churchId: YT,
      memberNo: "CCOS-2026-00002",
      first: "Aaron",
      last: "Aardvark",
    });
    // Someone outside the organization entirely.
    await seedMember({
      id: "mem_other_001",
      churchId: OTHER,
      memberNo: "CCOS-2026-00009",
      first: "Stranger",
      last: "Person",
    });

    vi.mocked(getDb).mockResolvedValue(drizzle(client) as never);
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  describe("the picker", () => {
    it("lists a daughter's member, so their seat can be granted at all", async () => {
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).toContain("mem_yt_002");
    });

    it("says which church a daughter's member stands on", async () => {
      const rows = await listUnlinkedMembers(TB);
      const paul = rows.find((row) => row.id === "mem_yt_002");
      expect(paul?.churchName).toBe("Yes Team");
      expect(paul?.fromDaughter).toBe(true);
      expect(paul?.churchId).toBe(YT);
    });

    it("does not tag its own members, because one church needs no label", async () => {
      const rows = await listUnlinkedMembers(TB);
      const own = rows.find((row) => row.id === "mem_tb_001");
      expect(own?.fromDaughter).toBe(false);
    });

    it("puts the open church's own roll first", async () => {
      // Aaron sorts before Zoe, so only the own-church-first rule can explain it.
      const rows = await listUnlinkedMembers(TB);
      expect(rows[0]?.id).toBe("mem_tb_001");
    });

    it("never reaches a church outside the organization", async () => {
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).not.toContain("mem_other_001");
    });

    it("does not offer a member who already signs in at this church", async () => {
      await seedMember({
        id: "mem_tb_002",
        churchId: TB,
        memberNo: "CCOS-2026-00003",
        first: "Pedro",
        last: "Penduko",
        email: "pedro@example.com",
      });
      await seedPerson("per_tb_pedro", TB, "pedro@example.com", true);
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).not.toContain("mem_tb_002");
    });

    it("still offers the daughter's row of the same person, because a seat is per church", async () => {
      // This is the real twin: one human, two rolls. Her seat at the mother church
      // must not hide her daughter row, or the daughter can never seat her.
      await seedMember({
        id: "mem_tb_001_human",
        churchId: TB,
        memberNo: "CCOS-2026-00004",
        first: "Joyful",
        last: "Papilla",
        email: "papillajoyful@gmail.com",
      });
      await seedPerson("per_tb_joy", TB, "papillajoyful@gmail.com", true);
      await seedMember({
        id: "mem_yt_joy",
        churchId: YT,
        memberNo: "CCOS-2026-00005",
        first: "Joyful",
        last: "Papilla",
        email: "papillajoyful@gmail.com",
      });
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).toContain("mem_yt_joy");
      expect(rows.map((row) => row.id)).not.toContain("mem_tb_001_human");
    });

    it("never offers a folded or archived row", async () => {
      await seedMember({
        id: "mem_yt_archived",
        churchId: YT,
        memberNo: "CCOS-2026-00001",
        first: "Joyful",
        last: "Papilla",
        status: "archived",
      });
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).not.toContain("mem_yt_archived");
    });

    it("closes when a stored policy restricts the subject", async () => {
      // The organization closed the member register below it. The picker must obey
      // the stored rule, not the fact that the two churches share a parent.
      await client.execute({
        sql: `INSERT INTO organizational_policies (id, organization_id, church_id, policy_key, state)
              VALUES ('pol_closed', ?, NULL, 'member_registry', 'restricted')`,
        args: [ORG],
      });
      const rows = await listUnlinkedMembers(TB);
      expect(rows.map((row) => row.id)).toEqual(["mem_tb_001"]);
    });

    it("finds a daughter's member by name in the search", async () => {
      const rows = await listUnlinkedMembers(TB, "aaron");
      expect(rows.map((row) => row.id)).toEqual(["mem_yt_002"]);
    });
  });

  describe("the seat's church", () => {
    it("lets the mother church grant access to a daughter's member", async () => {
      const owned = await ownsRecordOf({
        viewerChurchId: TB,
        recordChurchId: YT,
        viewerName: "The Blessed Church",
      });
      expect(owned.owns).toBe(true);
      expect(owned.via).toBe("mother");
    });

    it("refuses the daughter granting access to the mother's member", async () => {
      const owned = await ownsRecordOf({
        viewerChurchId: YT,
        recordChurchId: TB,
        viewerName: "Yes Team",
      });
      expect(owned.owns).toBe(false);
      expect(owned.reason).toContain("not its mother church");
    });

    it("refuses a church that is no relation at all", async () => {
      const owned = await ownsRecordOf({
        viewerChurchId: OTHER,
        recordChurchId: YT,
        viewerName: "Another Church",
      });
      expect(owned.owns).toBe(false);
    });
  });
});
