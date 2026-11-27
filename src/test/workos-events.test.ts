// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  identityEventAction,
  registryMove,
  REVOKED_LOGIN_STATUS,
} from "@/lib/identity-events-directory";
import { applyIdentityEvent } from "@/lib/identity-events.server";

// The identity provider may tell COSS.life that an address changed or a login
// vanished. It may never tell it that somebody may enter a church. Both halves are
// pinned here: what an event is read as, and the rows that decision writes.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const CHURCH = { id: "cch_yesteam_03", slug: "yesteam", name: "Youth and Empowered Soulwinning Team" };
const SISTER = { id: "cch_tbchurch_03", slug: "tbchurch", name: "The Blessed Church" };

const OLD = "ronnel.old@example.test";
const NEXT = "ronnel.new@example.test";
const WORKOS = "user_01ABC";

describe("what a WorkOS event is read as", () => {
  it("reads a deleted login as a deletion, with the identity it names", () => {
    const action = identityEventAction({
      id: "evt_1",
      event: "user.deleted",
      data: { id: WORKOS },
    });
    expect(action).toEqual({ kind: "identity-deleted", workosUserId: WORKOS });
  });

  it("reads an updated login as an address change, canonicalised", () => {
    const action = identityEventAction({
      id: "evt_2",
      event: "user.updated",
      data: { id: WORKOS, email: "  Ronnel.New@Example.TEST " },
    });
    expect(action).toEqual({ kind: "email-change", workosUserId: WORKOS, email: NEXT });
  });

  it("refuses to treat a WorkOS organization as a church", () => {
    const action = identityEventAction({
      id: "evt_3",
      event: "organization_membership.created",
      data: { id: "om_1", user_id: WORKOS },
    });
    expect(action.kind).toBe("ignore");
    expect(action.kind === "ignore" && action.reason).toContain("not a church");
  });

  it("ignores an event it does not act on", () => {
    const action = identityEventAction({ id: "evt_4", event: "user.created", data: { id: WORKOS } });
    expect(action.kind).toBe("ignore");
  });

  it("never reads a nameless event as a deletion", () => {
    for (const event of [
      { id: "evt_5" },
      { id: "evt_6", event: "user.deleted", data: {} },
      { id: "evt_7", event: "user.updated", data: { id: WORKOS } },
    ]) {
      expect(identityEventAction(event).kind).toBe("ignore");
    }
  });
});

describe("whether a login's address may follow an email change", () => {
  const base = { currentWorkosUserId: WORKOS, holderWorkosUserId: null };

  it("moves when the address is nobody else's", () => {
    expect(registryMove({ ...base, currentEmail: OLD, nextEmail: NEXT })).toEqual({
      kind: "move",
      from: OLD,
      to: NEXT,
    });
  });

  it("does nothing when the address is already recorded", () => {
    const move = registryMove({ ...base, currentEmail: NEXT, nextEmail: " Ronnel.New@example.test " });
    expect(move.kind).toBe("none");
  });

  it("does nothing when no login is recorded yet", () => {
    const move = registryMove({ ...base, currentEmail: null, nextEmail: NEXT });
    expect(move.kind).toBe("none");
  });

  it("refuses to take an address that is another login's", () => {
    const move = registryMove({
      currentEmail: OLD,
      currentWorkosUserId: WORKOS,
      nextEmail: NEXT,
      holderWorkosUserId: "user_OTHER",
    });
    expect(move.kind).toBe("refuse");
  });

  it("moves when the address is already held by this same login", () => {
    const move = registryMove({ ...base, currentEmail: OLD, nextEmail: NEXT });
    expect(move.kind).toBe("move");
  });
});

/* ------------------------------------------------------- against real tables */

const TABLES: Array<[string, unknown]> = [
  ["login_identities", schema.loginIdentities],
  ["people", schema.people],
  ["church_admins", schema.churchAdmins],
  ["church_auth_sessions", schema.churchAuthSessions],
  ["platform_users", schema.platformUsers],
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

async function rows(sql: string, args: Array<string | number | null> = []) {
  const result = await client.execute({ sql, args });
  return result.rows as unknown as Array<Record<string, unknown>>;
}

beforeEach(async () => {
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  const db = drizzle(client, { schema });
  vi.mocked(getDb).mockResolvedValue(db as never);
});

afterEach(() => {
  vi.clearAllMocks();
  client.close();
});

async function seedLogin(options: { email?: string; workosUserId?: string } = {}) {
  const email = options.email ?? OLD;
  const workosUserId = options.workosUserId ?? WORKOS;
  await insert("INSERT INTO login_identities (id, email, workos_user_id, status) VALUES (?, ?, ?, ?)", [
    email,
    email,
    workosUserId,
    "active",
  ]);
  await insert(
    "INSERT INTO people (id, church_id, workos_user_id, full_name, email, status) VALUES (?, ?, ?, ?, ?, ?)",
    ["ppl_01", CHURCH.id, workosUserId, "Ronnel Torralba", email, "active"],
  );
  await insert(
    "INSERT INTO people (id, church_id, workos_user_id, full_name, email, status) VALUES (?, ?, ?, ?, ?, ?)",
    ["ppl_02", SISTER.id, workosUserId, "Ronnel Torralba", email, "active"],
  );
  await insert(
    "INSERT INTO church_admins (id, church_id, email, workos_user_id, status) VALUES (?, ?, ?, ?, ?)",
    ["adm_01", CHURCH.id, email, workosUserId, "active"],
  );
}

describe("applying an event to real rows", () => {
  it("moves the address on the login and on every church record that carries it", async () => {
    await seedLogin();

    const result = await applyIdentityEvent({
      id: "evt_1",
      event: "user.updated",
      data: { id: WORKOS, email: NEXT },
    });

    expect(result.outcome).toBe("moved");
    expect(await rows("SELECT email FROM login_identities")).toEqual([{ email: NEXT }]);
    const names = await rows("SELECT church_id, email FROM people ORDER BY church_id");
    expect(names.map((row) => row["church_id"])).toEqual([SISTER.id, CHURCH.id].sort());
    expect(names.every((row) => row["email"] === NEXT)).toBe(true);
    expect(await rows("SELECT email FROM church_admins")).toEqual([{ email: NEXT }]);
  });

  it("leaves a church alone when it already holds that address, and moves the rest", async () => {
    await seedLogin();
    // The open church already has somebody at the new address.
    await insert(
      "INSERT INTO people (id, church_id, workos_user_id, full_name, email, status) VALUES (?, ?, ?, ?, ?, ?)",
      ["ppl_03", CHURCH.id, "user_SOMEBODY_ELSE", "Somebody Else", NEXT, "active"],
    );

    const result = await applyIdentityEvent({
      id: "evt_2",
      event: "user.updated",
      data: { id: WORKOS, email: NEXT },
    });

    expect(result.outcome).toBe("moved");
    expect(result.skippedChurches).toEqual([CHURCH.id]);
    // The other church still followed, so the person is not locked out everywhere.
    const sister = await rows("SELECT email FROM people WHERE id = ?", ["ppl_02"]);
    expect(sister).toEqual([{ email: NEXT }]);
  });

  it("refuses to hand one login's address to another", async () => {
    await seedLogin();
    await insert("INSERT INTO login_identities (id, email, workos_user_id, status) VALUES (?, ?, ?, ?)", [
      NEXT,
      NEXT,
      "user_OTHER",
      "active",
    ]);

    const result = await applyIdentityEvent({
      id: "evt_3",
      event: "user.updated",
      data: { id: WORKOS, email: NEXT },
    });

    expect(result.outcome).toBe("ignored");
    // Nobody is now signed in as somebody else: the guard row still names its own.
    const held = await rows("SELECT workos_user_id FROM login_identities WHERE email = ?", [NEXT]);
    expect(held).toEqual([{ workos_user_id: "user_OTHER" }]);
  });

  it("ends every church session when the login is deleted, and marks it revoked", async () => {
    await seedLogin();
    for (const [index, churchId] of [CHURCH.id, SISTER.id].entries()) {
      await insert(
        "INSERT INTO church_auth_sessions (id, church_id, person_id, workos_user_id, expires_at) VALUES (?, ?, ?, ?, ?)",
        [
          `ses_0${index}`,
          churchId,
          index === 0 ? "ppl_01" : "ppl_02",
          WORKOS,
          Math.floor(Date.now() / 1000) + 3600,
        ],
      );
    }

    const result = await applyIdentityEvent({
      id: "evt_4",
      event: "user.deleted",
      data: { id: WORKOS },
    });

    expect(result.outcome).toBe("revoked");
    expect(await rows("SELECT id FROM church_auth_sessions")).toHaveLength(0);
    expect(await rows("SELECT status FROM login_identities")).toEqual([
      { status: REVOKED_LOGIN_STATUS },
    ]);
    // The member record survives: a deleted login is not a deleted person.
    expect(await rows("SELECT id FROM people")).toHaveLength(2);
  });

  it("changes nothing at all for a WorkOS organization event", async () => {
    await seedLogin();

    const result = await applyIdentityEvent({
      id: "evt_5",
      event: "organization_membership.created",
      data: { id: "om_1", user_id: WORKOS, organization_id: "org_1" },
    });

    expect(result.outcome).toBe("ignored");
    expect(await rows("SELECT email FROM login_identities")).toEqual([{ email: OLD }]);
    expect(await rows("SELECT status FROM login_identities")).toEqual([{ status: "active" }]);
  });
});

/* --------------------------------------------------------------- the endpoint */

/** Sign exactly as the provider does: HMAC-SHA256 over id.timestamp.body. */
async function sign(secret: string, id: string, timestamp: string, body: string) {
  const body64 = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const keyBytes = Uint8Array.from(atob(body64), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  return `v1,${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

describe("the endpoint the provider calls", () => {
  const SECRET = `whsec_${btoa("a-test-signing-secret-value")}`;
  const saved = process.env["WORKOS_WEBHOOK_SECRET"];

  afterEach(() => {
    if (saved === undefined) delete process.env["WORKOS_WEBHOOK_SECRET"];
    else process.env["WORKOS_WEBHOOK_SECRET"] = saved;
  });

  async function post(headers: Record<string, string>, body: string) {
    const { publicWorkosEventsApi } = await import("@/api/public-workos-events.server");
    return publicWorkosEventsApi.request("/", { method: "POST", headers, body });
  }

  it("refuses everything until a signing secret is configured", async () => {
    delete process.env["WORKOS_WEBHOOK_SECRET"];
    const response = await post({}, '{"event":"user.deleted","data":{"id":"user_01ABC"}}');
    expect(response.status).toBe(503);
  });

  it("refuses an event it cannot prove came from the provider", async () => {
    process.env["WORKOS_WEBHOOK_SECRET"] = SECRET;
    const response = await post({}, '{"event":"user.deleted","data":{"id":"user_01ABC"}}');
    expect(response.status).toBe(401);
  });

  it("refuses a body that was altered after signing", async () => {
    process.env["WORKOS_WEBHOOK_SECRET"] = SECRET;
    const id = "msg_01";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(SECRET, id, timestamp, '{"event":"user.updated"}');
    const response = await post(
      { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signature },
      '{"event":"user.deleted","data":{"id":"user_01ABC"}}',
    );
    expect(response.status).toBe(401);
  });

  it("accepts a properly signed event and applies it", async () => {
    process.env["WORKOS_WEBHOOK_SECRET"] = SECRET;
    await seedLogin();
    const body = JSON.stringify({ event: "user.updated", data: { id: WORKOS, email: NEXT } });
    const id = "msg_02";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(SECRET, id, timestamp, body);

    const response = await post(
      { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signature },
      body,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "moved" });
    expect(await rows("SELECT email FROM login_identities")).toEqual([{ email: NEXT }]);
  });
});

