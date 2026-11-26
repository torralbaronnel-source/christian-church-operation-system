import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  qrPayloadFor,
  scanOutcome,
  tokenFromScan,
  notAMemberMessage,
} from "@/features/membership/member-identity-directory";
import {
  ensureMemberIdentity,
  issueMemberQr,
  resolveMemberScan,
  resolvePublicPass,
  revokeMemberQr,
} from "@/features/membership/member-identity.server";
import {
  linkIdentities,
  undoIdentityLink,
} from "@/features/membership/identity-directory.server";

// The collision this file exists for: Church A, Church B and Church C may each
// hand "CCOS-2026-00001" to a different person. Before the identity registry,
// a QR built from that number would mark whichever row the lookup reached first
// — so the test seeds exactly that situation and scans one church at a time.
//
// Tenancy itself is stubbed: `resolveTenant` is replaced with a plain answer, so
// this file proves the identity and scan rules rather than repeating the tenant
// suite's work.

// `vi.mock` is lifted above the imports, so the church list it reads must be
// hoisted with it. Without this the mock factory runs before `CHURCHES` exists
// and the whole file dies at import time.
const { CHURCHES } = vi.hoisted(() => ({
  CHURCHES: [
    { id: "cch_grace_01", slug: "grace", name: "Grace Community Church" },
    { id: "cch_hope_01", slug: "hope", name: "Hope Chapel" },
  ],
}));

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
// The link records an audit entry, and the audit helper reaches the signed-in
// staff session only to name the actor. This file names the actor itself.
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn(async () => {}) }));
// The real tenant module reaches the session stack only to answer "who is
// signed in", and this file answers that itself. The request-access helpers it
// pulls in are stubbed here so nothing from TanStack Start is loaded at all.
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  getRequest: () => new Request("https://coss.life/"),
}));
vi.mock("@/lib/tenant.server", () => ({
  resolveTenant: vi.fn(async (churchId?: string | null) => {
    const row = CHURCHES.find((church) => church.id === churchId);
    return row ? { church: row } : { notFound: churchId ?? "" };
  }),
}));

const TABLES: Array<[string, unknown]> = [
  ["church_members", schema.churchMembers],
  ["member_identities", schema.memberIdentities],
  ["member_qr_tokens", schema.memberQrTokens],
  ["qr_scan_logs", schema.qrScanLogs],
  ["identity_link_requests", schema.identityLinkRequests],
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

async function seed() {
  for (const church of CHURCHES) {
    await insert(`INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)`, [
      church.id,
      church.slug,
      church.name,
      "active",
    ]);
  }

  // The same number, two churches, two different people.
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, global_person_id,
       first_name, last_name, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["mem_grace_001", CHURCHES[0]!.id, "CCOS-2026-00001", "per_mem_grace_001", "Juan", "Dela Cruz", "active"],
  );
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, global_person_id,
       first_name, last_name, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["mem_hope_001", CHURCHES[1]!.id, "CCOS-2026-00001", "per_mem_hope_001", "Pedro", "Santos", "active"],
  );
  await insert(`INSERT INTO member_identities (id, status) VALUES (?, ?)`, ["per_mem_grace_001", "active"]);
  await insert(`INSERT INTO member_identities (id, status) VALUES (?, ?)`, ["per_mem_hope_001", "active"]);
}

/** A second person on Grace's own roll, added only by the linking test. */
async function addSecondGraceMember() {
  await insert(
    `INSERT INTO church_members (id, church_id, permanent_member_no, global_person_id,
       first_name, last_name, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ["mem_grace_002", CHURCHES[0]!.id, "CCOS-2026-00002", "per_mem_grace_002", "Maria", "Reyes", "active"],
  );
  await insert(`INSERT INTO member_identities (id, status) VALUES (?, ?)`, ["per_mem_grace_002", "active"]);
}

describe("a card holder who belongs to two churches", () => {
  // The whole reason the registry exists: the same human being on two rolls, two
  // churches' own numbers, one card. Linking must add a fact, not rewrite one.
  it("joins two identities without moving a membership or a number", async () => {
    const numbersBefore = (
      await client.execute(`SELECT permanent_member_no FROM church_members ORDER BY id`)
    ).rows.map((row) => row["permanent_member_no"]);

    const verdict = await linkIdentities({
      sourceId: "per_mem_hope_001",
      targetId: "per_mem_grace_001",
      reason: "Same person, confirmed by the office.",
      actor: "owner@coss.life",
    });
    expect(verdict.ok).toBe(true);

    const numbersAfter = (
      await client.execute(`SELECT permanent_member_no FROM church_members ORDER BY id`)
    ).rows.map((row) => row["permanent_member_no"]);
    expect(numbersAfter).toEqual(numbersBefore);

    // The losing identity keeps its row and points at the survivor.
    const [linked] = (
      await client.execute(
        `SELECT status, merged_into_id FROM member_identities WHERE id = 'per_mem_hope_001'`,
      )
    ).rows;
    expect(linked?.["status"]).toBe("merged");
    expect(linked?.["merged_into_id"]).toBe("per_mem_grace_001");

    const links = await client.execute(`SELECT linked_by, status FROM identity_link_requests`);
    expect(links.rows).toHaveLength(1);
    expect(links.rows[0]?.["linked_by"]).toBe("owner@coss.life");
  });

  it("refuses to join two identities that sit in one church", async () => {
    await addSecondGraceMember();
    const result = await linkIdentities({
      sourceId: "per_mem_grace_001",
      targetId: "per_mem_grace_002",
      reason: "",
      actor: "owner@coss.life",
    });
    expect(result.ok).toBe(false);
    // Rows in one church are not proof of one person, and joining them would
    // make a scan ambiguous again.
  });

  it("keeps the person's identity when their church removes their record", async () => {
    // Archiving removes the roll row and retires the number. The human being is
    // not deleted with it: the identity, and every pass ever issued to it, stays
    // on file, which is what lets an old card still be traced.
    const issued = await issueMemberQr("mem_grace_001");
    await client.execute(`DELETE FROM church_members WHERE id = 'mem_grace_001'`);

    const identity = await client.execute(
      `SELECT id, status FROM member_identities WHERE id = 'per_mem_grace_001'`,
    );
    expect(identity.rows).toHaveLength(1);
    expect(identity.rows[0]?.["status"]).toBe("active");

    const credentials = await client.execute(
      `SELECT status FROM member_qr_tokens WHERE identity_id = 'per_mem_grace_001'`,
    );
    expect(credentials.rows).toHaveLength(1);
    expect(credentials.rows[0]?.["status"]).toBe("active");

    // Nothing in this church's roll answers for that identity any more, so the
    // page a card opens says so rather than naming a person who has left.
    const pass = await resolvePublicPass(issued!.payload);
    expect(pass.status).not.toBe("valid");
  });

  it("undoes a link and leaves both people standing", async () => {
    await linkIdentities({
      sourceId: "per_mem_hope_001",
      targetId: "per_mem_grace_001",
      reason: "Same person.",
      actor: "owner@coss.life",
    });
    const undone = await undoIdentityLink("per_mem_hope_001", "owner@coss.life");
    expect(undone.ok).toBe(true);

    const [row] = (
      await client.execute(
        `SELECT status, merged_into_id FROM member_identities WHERE id = 'per_mem_hope_001'`,
      )
    ).rows;
    expect(row?.["merged_into_id"]).toBeNull();
    expect(row?.["status"]).toBe("active");

    // The record of the attempt survives, so an office can see what was decided.
    const links = await client.execute(`SELECT status FROM identity_link_requests`);
    expect(links.rows[0]?.["status"]).toBe("undone");
  });
});

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  await createTable("churches", schema.churches);
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  await seed();
});

describe("the two numbers never collide", () => {
  it("keeps the same number on two different people in two churches", async () => {
    const result = await client.execute({
      sql: `SELECT church_id, first_name FROM church_members WHERE permanent_member_no = ?`,
      args: ["CCOS-2026-00001"],
    });
    expect(result.rows).toHaveLength(2);
  });

  it("gives each roll row its own global identity", async () => {
    const result = await client.execute(
      `SELECT global_person_id FROM church_members ORDER BY id`,
    );
    // The two identities differ, which is what stops a scan from picking one.
    expect(result.rows.map((row) => row["global_person_id"])).toEqual([
      "per_mem_grace_001",
      "per_mem_hope_001",
    ]);
  });
});

describe("a permanent pass resolves inside the scanning church", () => {
  it("matches Juan in Grace and shows Grace's own number", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    expect(issued?.payload.startsWith("https://coss.life/q/")).toBe(true);

    const scan = await resolveMemberScan(issued!.payload, CHURCHES[0]!.id);
    expect(scan.kind).toBe("matched");
    expect(scan.match?.name).toBe("Juan Dela Cruz");
    expect(scan.match?.memberNo).toBe("CCOS-2026-00001");
    expect(scan.match?.memberId).toBe("mem_grace_001");
  });

  it("refuses the very same pass in Hope, whose roll holds Pedro", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    const scan = await resolveMemberScan(issued!.payload, CHURCHES[1]!.id);

    expect(scan.kind).toBe("not_a_member");
    expect(scan.match).toBeUndefined();
    // The sentence names Hope and never mentions Grace.
    expect(scan.message).toBe("This person has no membership in Hope Chapel. Nothing was recorded.");
    expect(scan.message).not.toContain("Grace");
  });

  it("never creates a membership on the strength of a scan", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    await resolveMemberScan(issued!.payload, CHURCHES[1]!.id);

    const result = await client.execute({
      sql: `SELECT id FROM church_members WHERE church_id = ?`,
      args: [CHURCHES[1]!.id],
    });
    expect(result.rows).toHaveLength(1);
  });

  it("refuses a member number typed in as if it were a pass", async () => {
    const scan = await resolveMemberScan("CCOS-2026-00001", CHURCHES[0]!.id);
    expect(scan.kind).toBe("unknown");
    expect(scan.match).toBeUndefined();
  });
});

describe("what the card holder sees", () => {
  // The page a phone opens shows a name and the printed number. Not a phone
  // number, not an address, and never the list of churches the person belongs to.
  it("shows the name and the number, and nothing else", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    const pass = await resolvePublicPass(issued!.payload);

    expect(pass).toEqual({
      status: "valid",
      displayName: "Juan Dela Cruz",
      memberNo: "CCOS-2026-00001",
    });
    // No contact detail and no church list can be read off the answer.
    expect(Object.keys(pass).sort()).toEqual(["displayName", "memberNo", "status"]);
  });

  it("answers a withdrawn card and an invented one the same way", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    await revokeMemberQr(issued!.tokenId, "Lost.");

    const withdrawn = await resolvePublicPass(issued!.payload);
    const invented = await resolvePublicPass(qrPayloadFor("y".repeat(32)));
    expect(withdrawn.status).not.toBe("valid");
    expect(invented.status).not.toBe("valid");
  });

  it("refuses a member number, which is not a credential", async () => {
    const pass = await resolvePublicPass("CCOS-2026-00001");
    expect(pass.status).toBe("unknown");
  });
});

describe("a revoked pass stops working", () => {
  it("refuses after it is withdrawn, and says why", async () => {
    const issued = await issueMemberQr("mem_hope_001");
    const before = await resolveMemberScan(issued!.payload, CHURCHES[1]!.id);
    expect(before.kind).toBe("matched");

    const revoked = await revokeMemberQr(issued!.tokenId, "Card reported lost.");
    expect(revoked.ok).toBe(true);

    const after = await resolveMemberScan(issued!.payload, CHURCHES[1]!.id);
    expect(after.kind).toBe("revoked");
    expect(after.match).toBeUndefined();
  });

  it("keeps the withdrawn credential on file with its reason", async () => {
    const issued = await issueMemberQr("mem_hope_001");
    await revokeMemberQr(issued!.tokenId, "Card reported lost.");

    const result = await client.execute({
      sql: `SELECT status, revoked_reason FROM member_qr_tokens WHERE id = ?`,
      args: [issued!.tokenId],
    });
    expect(result.rows[0]?.["status"]).toBe("revoked");
    expect(result.rows[0]?.["revoked_reason"]).toBe("Card reported lost.");
  });

  it("issues a working new pass without changing the person's identity", async () => {
    const first = await issueMemberQr("mem_hope_001");
    const second = await issueMemberQr("mem_hope_001");

    expect(second!.token).not.toBe(first!.token);
    const scan = await resolveMemberScan(second!.payload, CHURCHES[1]!.id);
    expect(scan.kind).toBe("matched");
    expect(scan.match?.memberId).toBe("mem_hope_001");
  });

  // Reissuing voids the card it replaces. A pass reported lost must not keep
  // working just because the member asked for a new one.
  it("retires the pass it replaces, so the old card stops working", async () => {
    const first = await issueMemberQr("mem_hope_001");
    expect((await resolveMemberScan(first!.payload, CHURCHES[1]!.id)).kind).toBe("matched");

    await issueMemberQr("mem_hope_001");

    const after = await resolveMemberScan(first!.payload, CHURCHES[1]!.id);
    expect(after.kind).toBe("revoked");
    expect(after.match).toBeUndefined();
  });
});

describe("the token itself", () => {
  it("stores only a hash, never the token a scanner could reuse", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    const result = await client.execute(`SELECT token_hash FROM member_qr_tokens`);
    const stored = String(result.rows[0]?.["token_hash"] ?? "");

    expect(stored).toHaveLength(64);
    expect(stored).not.toBe(issued!.token);
    expect(stored).not.toContain(issued!.token);
  });

  it("issues a different token every time", async () => {
    const one = await issueMemberQr("mem_grace_001");
    const two = await issueMemberQr("mem_grace_001");
    expect(one!.token).not.toBe(two!.token);
  });

  it("reads a token out of a URL, a bare token and a deep link", () => {
    const token = "a".repeat(31) + "Z";
    expect(tokenFromScan(qrPayloadFor(token))).toBe(token);
    expect(tokenFromScan(token)).toBe(token);
    expect(tokenFromScan(`coss://person/${token}`)).toBe(token);
  });

  it("refuses a member number, a short value and an empty read", () => {
    expect(tokenFromScan("CCOS-2026-00001")).toBeUndefined();
    expect(tokenFromScan("short")).toBeUndefined();
    expect(tokenFromScan("")).toBeUndefined();
    expect(tokenFromScan("https://coss.life/q/")).toBeUndefined();
  });
});

describe("an identity is created once and kept", () => {
  it("returns the same identity when asked twice", async () => {
    const first = await ensureMemberIdentity("mem_grace_001");
    const second = await ensureMemberIdentity("mem_grace_001");
    expect(first?.id).toBe("per_mem_grace_001");
    expect(second?.id).toBe(first?.id);

    const result = await client.execute(`SELECT count(*) AS n FROM member_identities`);
    expect(Number(result.rows[0]?.["n"])).toBe(2);
  });

  it("links a row that predates the registry without rewriting it", async () => {
    await insert(
      `INSERT INTO church_members (id, church_id, permanent_member_no, first_name, last_name, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ["mem_grace_002", CHURCHES[0]!.id, "CCOS-2026-00002", "Maria", "Reyes", "active"],
    );

    const identity = await ensureMemberIdentity("mem_grace_002");
    expect(identity?.id).toBe("per_mem_grace_002");

    const result = await client.execute({
      sql: `SELECT global_person_id, permanent_member_no FROM church_members WHERE id = ?`,
      args: ["mem_grace_002"],
    });
    expect(result.rows[0]?.["global_person_id"]).toBe("per_mem_grace_002");
    // The church's own number is untouched by the identity registry.
    expect(result.rows[0]?.["permanent_member_no"]).toBe("CCOS-2026-00002");
  });
});

describe("the scan trail", () => {
  // A scan is a sensitive act even when it records nothing, so each of the four
  // answers is written down - with the outcome and its reason, never the token.
  it("records every answer, and never the token", async () => {
    const issued = await issueMemberQr("mem_grace_001");
    await resolveMemberScan(issued!.payload, CHURCHES[0]!.id);

    const rows = await client.execute({
      sql: `SELECT outcome, reason_code FROM qr_scan_logs WHERE church_id = ? ORDER BY scanned_at`,
      args: [CHURCHES[0]!.id],
    });
    expect(rows.rows.at(-1)?.["outcome"]).toBe("matched");

    // Reading a pass at the church that does not hold them is recorded too.
    await resolveMemberScan(issued!.payload, CHURCHES[1]!.id);
    const refused = await client.execute({
      sql: `SELECT outcome FROM qr_scan_logs WHERE church_id = ?`,
      args: [CHURCHES[1]!.id],
    });
    expect(refused.rows.at(-1)?.["outcome"]).toBe("not_a_member");

    // The token itself is never written. Only a hash is stored, and only on the
    // credential row.
    const leaked = await client.execute({
      sql: `SELECT count(*) AS n FROM qr_scan_logs WHERE reason_code = ? OR outcome = ?`,
      args: [issued!.token, issued!.token],
    });
    expect(Number(leaked.rows[0]?.["n"])).toBe(0);
  });

  it("records an invented code as unknown, naming no credential", async () => {
    const invented = qrPayloadFor("z".repeat(32));
    const scan = await resolveMemberScan(invented, CHURCHES[0]!.id);
    // The code nobody ever issued is unknown, not revoked: the test's own title
    // said so while it asserted the old, wrong answer.
    expect(scan.kind).toBe("unknown");

    const row = await client.execute({
      sql: `SELECT credential_id, reason_code FROM qr_scan_logs ORDER BY scanned_at DESC LIMIT 1`,
    });
    expect(row.rows[0]?.["credential_id"]).toBeNull();
    expect(row.rows[0]?.["reason_code"]).toBe("unknown_token");
  });
});

describe("the four answers", () => {
  it("orders them so a dead pass is never reported as unknown", () => {
    expect(
      scanOutcome({ tokenUsable: false, identityFound: true, membershipFound: true, churchName: "Hope" })
        .kind,
    ).toBe("revoked");
    expect(
      scanOutcome({ tokenUsable: true, identityFound: false, membershipFound: false, churchName: "Hope" })
        .kind,
    ).toBe("unknown");
    expect(
      scanOutcome({ tokenUsable: true, identityFound: true, membershipFound: false, churchName: "Hope" })
        .message,
    ).toBe(notAMemberMessage("Hope"));
    expect(
      scanOutcome({ tokenUsable: true, identityFound: true, membershipFound: true, churchName: "Hope" })
        .kind,
    ).toBe("matched");
  });

  // A code this registry never issued is not a withdrawn one. Reporting it as
  // revoked sent the usher to the office for a card that never existed, and the
  // live scan log recorded "unknown_token" under the outcome "revoked".
  it("calls a code nobody issued unknown, and keeps revoked for a withdrawn pass", () => {
    expect(
      scanOutcome({
        tokenUsable: false,
        credentialKnown: false,
        identityFound: false,
        membershipFound: false,
        churchName: "Hope",
      }).kind,
    ).toBe("unknown");
    expect(
      scanOutcome({
        tokenUsable: false,
        credentialKnown: true,
        identityFound: false,
        membershipFound: false,
        churchName: "Hope",
      }).kind,
    ).toBe("revoked");
  });
});

describe("one live pass per person", () => {
  // Two printed cards for the same person is how a lost pass keeps working
  // after the office has already replaced it. The registry holds one live
  // credential, and every superseded one is kept for the record.
  it("leaves exactly one active pass after repeated issuing", async () => {
    await issueMemberQr("mem_grace_001");
    await issueMemberQr("mem_grace_001");
    const third = await issueMemberQr("mem_grace_001");

    const active = await client.execute({
      sql: `SELECT count(*) AS n FROM member_qr_tokens WHERE identity_id = ? AND status = 'active'`,
      args: ["per_mem_grace_001"],
    });
    expect(Number(active.rows[0]?.["n"])).toBe(1);

    // The newest card works, and the two before it do not.
    expect((await resolveMemberScan(third!.payload, CHURCHES[0]!.id)).kind).toBe("matched");
    const retired = await client.execute({
      sql: `SELECT count(*) AS n FROM member_qr_tokens WHERE identity_id = ? AND status = 'revoked'`,
      args: ["per_mem_grace_001"],
    });
    expect(Number(retired.rows[0]?.["n"])).toBeGreaterThanOrEqual(2);
  });
});
