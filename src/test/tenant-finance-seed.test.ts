import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { financeAccounts, funds } from "@/lib/schema";
import { seedTenantFinance } from "@/lib/tenant-provisioning.server";

// The welcome email is not part of this rule, and its sender reads Resend
// settings at call time — mocked so the finance seed is tested on its own.
vi.mock("@/lib/email.server", () => ({
  emailConfigured: () => false,
  sendTransactionalEmail: vi.fn(),
}));

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

let client: Client;

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  await client.executeMultiple(`
    CREATE TABLE churches ( id TEXT PRIMARY KEY NOT NULL, slug TEXT NOT NULL, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT );
    CREATE TABLE funds (
      id TEXT PRIMARY KEY NOT NULL,
      church_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'general',
      restriction TEXT NOT NULL DEFAULT 'unrestricted',
      created_at TEXT NOT NULL DEFAULT (current_timestamp),
      updated_at TEXT NOT NULL DEFAULT (current_timestamp)
    );
    CREATE UNIQUE INDEX funds_church_name_idx ON funds (church_id, name);
    CREATE TABLE finance_accounts (
      id TEXT PRIMARY KEY NOT NULL,
      church_id TEXT NOT NULL,
      fund_id TEXT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'bank',
      opening_balance INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (current_timestamp),
      updated_at TEXT NOT NULL DEFAULT (current_timestamp)
    );
    CREATE UNIQUE INDEX finance_accounts_church_name_idx ON finance_accounts (church_id, name);
  `);
  vi.mocked(getDb).mockResolvedValue(drizzle(client) as never);
});

afterEach(() => {
  client.close();
});

const CHURCH = { id: "cch_grace_01", slug: "grace" };

async function seed() {
  return seedTenantFinance(CHURCH);
}

async function accountKinds() {
  const db = drizzle(client);
  const rows = await db
    .select({ name: financeAccounts.name, kind: financeAccounts.kind })
    .from(financeAccounts)
    .where(eq(financeAccounts.churchId, CHURCH.id));
  return rows;
}

describe("a newly provisioned church", () => {
  it("opens with the four funds every Philippine church reports against", async () => {
    const result = await seed();
    expect(result.fundsCreated).toBe(4);

    const db = drizzle(client);
    const rows = await db
      .select({ kind: funds.kind })
      .from(funds)
      .where(eq(funds.churchId, CHURCH.id));
    expect(rows.map((row) => row.kind).sort()).toEqual([
      "benevolence",
      "building",
      "general",
      "missions",
    ]);
  });

  it("gets both money accounts, and the cash box is the one offerings land in", async () => {
    const result = await seed();
    expect(result.accountsCreated).toBe(2);

    const kinds = (await accountKinds()).map((row) => row.kind).sort();
    expect(kinds).toEqual(["bank", "petty-cash"]);

    // Locking a batch with no account named posts into this one.
    const cashBox = (await accountKinds()).find((row) => row.kind === "petty-cash");
    const db = drizzle(client);
    const [row] = await db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(and(eq(financeAccounts.churchId, CHURCH.id), eq(financeAccounts.name, cashBox!.name)));
    expect(row, "the cash box account should exist").toBeDefined();
    expect(result.cashAccountId).toBe(row!.id);
  });

  it("points both accounts at the general fund, so money is never left unfunded", async () => {
    await seed();
    const db = drizzle(client);
    const [general] = await db
      .select({ id: funds.id })
      .from(funds)
      .where(and(eq(funds.churchId, CHURCH.id), eq(funds.kind, "general")));
    const accounts = await db
      .select({ fundId: financeAccounts.fundId })
      .from(financeAccounts)
      .where(eq(financeAccounts.churchId, CHURCH.id));
    expect(general, "a general fund should exist").toBeDefined();
    expect(accounts).toHaveLength(2);
    for (const account of accounts) expect(account.fundId).toBe(general!.id);
  });
});

describe("a church that already has its own ledger", () => {
  it("keeps its renamed bank and only gains the missing cash box", async () => {
    const db = drizzle(client);
    // Mirrors gnccc as it actually stood: four funds under its own names, and
    // one bank the treasurer renamed. Only the cash box was missing.
    await db.insert(funds).values([
      { id: "fnd_ccc_01_01", churchId: CHURCH.id, name: "General Operating Fund", kind: "general" },
      { id: "fnd_ccc_01_02", churchId: CHURCH.id, name: "Building & Facility Fund", kind: "building" },
      { id: "fnd_ccc_01_03", churchId: CHURCH.id, name: "Missions & Outreach Fund", kind: "missions" },
      { id: "fnd_ccc_01_04", churchId: CHURCH.id, name: "Pastoral Benevolence Fund", kind: "benevolence" },
    ]);
    await db.insert(financeAccounts).values({
      id: "acc_ccc_01_001",
      churchId: CHURCH.id,
      fundId: "fnd_ccc_01_01",
      name: "BDO Current",
      kind: "bank",
    });

    const result = await seed();

    // The four funds were already there by kind, so none were added — and its
    // own names are left alone.
    expect(result.fundsCreated).toBe(0);
    // Only the cash box was missing. A second bank here would leave the
    // treasurer choosing between "BDO Current" and a blank "Bank account".
    expect(result.accountsCreated).toBe(1);
    const rows = await accountKinds();
    expect(rows.filter((row) => row.kind === "bank")).toHaveLength(1);
    expect(rows.map((row) => row.name)).toContain("BDO Current");
    expect(rows.map((row) => row.name)).toContain("Cash on hand");
    expect(result.cashAccountId).toBe("acc_grace_cash");
  });

  it("provisions nothing twice when run again", async () => {
    await seed();
    const second = await seed();
    expect(second.fundsCreated).toBe(0);
    expect(second.accountsCreated).toBe(0);
    expect(await accountKinds()).toHaveLength(2);
  });
});
