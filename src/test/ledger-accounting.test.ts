import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import {
  allocateDocumentNumber,
  balanceSheet,
  birPeriodFor,
  birPeriodsForYear,
  birReadiness,
  documentSeriesError,
  exportBatchError,
  formatRateBp,
  incomeStatement,
  isOfficialDocument,
  journalEntryError,
  journalTotals,
  postingForDocument,
  qbJournalEntryPayload,
  trialBalance,
  vatOnGross,
  vatOnNet,
  type LedgerAccountRecord,
  type JournalLineRecord,
} from "@/features/finance/ledger-directory";
import { ensureLedgerSetup, loadLedger, postFinanceDocuments } from "@/features/finance/ledger.server";

// The accounting core: what makes an entry balanced, where each peso is posted,
// and whether a document may call itself official.
//
// The money rules are pure, so they are checked directly. The posting bridge is
// checked against a real database, because the point of it is what ends up in
// the rows.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

// The session resolver wants a signed-in person; these tests are about the
// ledger, so the church is supplied directly and every rule stays real.
vi.mock("@/lib/tenant.server", () => ({
  resolveTenant: async (churchId?: string | null) => ({
    church: { id: churchId ?? CHURCH },
    notFound: false,
    ambiguous: false,
  }),
  otherChurchMessage: "That church is not the one you are signed in to.",
  chooseChurchMessage: "Choose a church first.",
  missingChurchMessage: "No church is signed in.",
}));

const CHURCH = "cch_test_01";

/* ───────────────────────────────── where each peso is posted ───────────── */

describe("postingForDocument", () => {
  it("books an offering into the bank and into tithes and offerings", () => {
    const lines = postingForDocument({
      sourceType: "offering",
      direction: "in",
      amountMinor: 500_000,
      accountKind: "bank",
      fundKind: "general",
    });
    expect(lines).toEqual([
      { accountCode: "1020", debitMinor: 500_000, creditMinor: 0 },
      { accountCode: "4010", debitMinor: 0, creditMinor: 500_000 },
    ]);
  });

  it("sends a missions gift to missions income, not to tithes", () => {
    const lines = postingForDocument({
      sourceType: "donation",
      direction: "in",
      amountMinor: 100_000,
      accountKind: "e-wallet",
      fundKind: "missions",
    });
    expect(lines?.map((line) => line.accountCode)).toEqual(["1030", "4030"]);
  });

  it("sends a building or benevolence gift to designated gifts", () => {
    for (const fundKind of ["building", "benevolence"]) {
      const lines = postingForDocument({
        sourceType: "donation",
        direction: "in",
        amountMinor: 100_000,
        accountKind: "bank",
        fundKind,
      });
      expect(lines?.[1]?.accountCode).toBe("4020");
    }
  });

  it("books an honorarium out of petty cash against its own expense account", () => {
    const lines = postingForDocument({
      sourceType: "expense",
      direction: "out",
      amountMinor: 250_000,
      accountKind: "petty-cash",
      expenseCategory: "Honorarium",
    });
    expect(lines).toEqual([
      { accountCode: "5030", debitMinor: 250_000, creditMinor: 0 },
      { accountCode: "1010", debitMinor: 0, creditMinor: 250_000 },
    ]);
  });

  it("falls back to Other Expense for a category nobody mapped", () => {
    const lines = postingForDocument({
      sourceType: "expense",
      direction: "out",
      amountMinor: 1_000,
      accountKind: "bank",
      expenseCategory: "Something new",
    });
    expect(lines?.[0]?.accountCode).toBe("5090");
  });

  it("posts a transfer as one movement between two cash accounts, never as income", () => {
    // The classic hand-off bug: the finance module stores a transfer as an
    // outflow row plus an inflow row. Booking those separately would invent an
    // expense and an income that never happened.
    const lines = postingForDocument({
      sourceType: "transfer",
      direction: "out",
      amountMinor: 300_000,
      accountKind: "bank",
      toAccountKind: "petty-cash",
    });
    expect(lines).toEqual([
      { accountCode: "1010", debitMinor: 300_000, creditMinor: 0 },
      { accountCode: "1020", debitMinor: 0, creditMinor: 300_000 },
    ]);
    expect(lines?.some((line) => line.accountCode.startsWith("4") || line.accountCode.startsWith("5"))).toBe(false);
  });

  it("refuses a 'transfer' between the same two accounts", () => {
    expect(
      postingForDocument({
        sourceType: "transfer",
        direction: "out",
        amountMinor: 1_000,
        accountKind: "bank",
        toAccountKind: "bank",
      }),
    ).toBeUndefined();
  });

  it("refuses to post nothing", () => {
    expect(postingForDocument({ sourceType: "donation", direction: "in", amountMinor: 0 })).toBeUndefined();
  });
});

/* ──────────────────────────────────────────── the balance rule ─────────── */

describe("journalEntryError", () => {
  const known = ["1010", "1020", "4010", "5030"];

  const entry = (lines: { accountCode: string; debitMinor: number; creditMinor: number }[], entryDate = "2026-03-01") =>
    journalEntryError({ lines, entryDate, knownAccountCodes: known });

  it("accepts a balanced entry", () => {
    expect(
      entry([
        { accountCode: "1020", debitMinor: 10_000, creditMinor: 0 },
        { accountCode: "4010", debitMinor: 0, creditMinor: 10_000 },
      ]),
    ).toBeUndefined();
  });

  it("refuses an entry that does not balance, and says by how much", () => {
    const error = entry([
      { accountCode: "1020", debitMinor: 10_000, creditMinor: 0 },
      { accountCode: "4010", debitMinor: 0, creditMinor: 9_000 },
    ]);
    expect(error).toContain("does not balance");
    expect(error).toContain("1000");
  });

  it("refuses a line that is both a debit and a credit", () => {
    expect(
      entry([
        { accountCode: "1020", debitMinor: 5_000, creditMinor: 5_000 },
        { accountCode: "4010", debitMinor: 0, creditMinor: 5_000 },
      ]),
    ).toContain("either a debit or a credit");
  });

  it("refuses an account that is not on this church's chart", () => {
    expect(
      entry([
        { accountCode: "9999", debitMinor: 1_000, creditMinor: 0 },
        { accountCode: "4010", debitMinor: 0, creditMinor: 1_000 },
      ]),
    ).toContain("not in this church's chart of accounts");
  });

  it("refuses a single line dressed up as an entry", () => {
    expect(entry([{ accountCode: "1020", debitMinor: 1_000, creditMinor: 0 }])).toContain("at least two lines");
  });

  it("refuses a negative amount and points at the reversal", () => {
    expect(
      entry([
        { accountCode: "1020", debitMinor: -500, creditMinor: 0 },
        { accountCode: "4010", debitMinor: 0, creditMinor: -500 },
      ]),
    ).toContain("post the reversal instead");
  });

  it("adds up both sides", () => {
    expect(
      journalTotals([
        { debitMinor: 100, creditMinor: 0 },
        { debitMinor: 0, creditMinor: 100 },
      ]),
    ).toEqual({ debitMinor: 100, creditMinor: 100, balanced: true, differenceMinor: 0 });
  });
});

/* ───────────────────────────────────────────── statements ──────────────── */

const account = (code: string, name: string, accountClass: LedgerAccountRecord["accountClass"], normalSide: "debit" | "credit"): LedgerAccountRecord => ({
  id: `lac_${code}`,
  code,
  name,
  accountClass,
  normalSide,
  qbType: accountClass === "income" ? "Income" : accountClass === "expense" ? "Expense" : "Bank",
  isActive: true,
});

const line = (accountCode: string, debitMinor: number, creditMinor: number): JournalLineRecord => ({
  id: `jl_${accountCode}_${debitMinor}_${creditMinor}`,
  entryId: "je_1",
  accountId: `lac_${accountCode}`,
  accountCode,
  accountName: accountCode,
  debitMinor,
  creditMinor,
});

describe("the three statements, hand-checked", () => {
  const accounts = [
    account("1010", "Cash on hand", "asset", "debit"),
    account("3010", "Net assets", "equity", "credit"),
    account("4010", "Tithes & offerings", "income", "credit"),
    account("5030", "Honorarium", "expense", "debit"),
  ];
  // ₱1,000 collected into the cash box, ₱250 honorarium paid out of it.
  const lines = [
    line("1010", 100_000, 0),
    line("4010", 0, 100_000),
    line("5030", 25_000, 0),
    line("1010", 0, 25_000),
  ];

  it("shows a trial balance that agrees on both sides", () => {
    const rows = trialBalance(accounts, lines);
    const debitTotal = rows.reduce((sum, row) => sum + row.debitMinor, 0);
    const creditTotal = rows.reduce((sum, row) => sum + row.creditMinor, 0);
    expect(debitTotal).toBe(creditTotal);
    expect(rows.find((row) => row.code === "1010")?.debitMinor).toBe(75_000);
  });

  it("reports income, expense and the net surplus", () => {
    const pnl = incomeStatement(accounts, lines);
    expect(pnl.totalIncomeMinor).toBe(100_000);
    expect(pnl.totalExpenseMinor).toBe(25_000);
    expect(pnl.netMinor).toBe(75_000);
  });

  it("shows the same 75 pesos sitting in the cash box on the balance sheet", () => {
    const sheet = balanceSheet(accounts, lines);
    expect(sheet.totalAssetsMinor).toBe(75_000);
    // Equity carries nothing in this fixture, so the sheet is honestly unbalanced
    // rather than pretending the money appeared from nowhere.
    expect(sheet.balanced).toBe(false);
    expect(sheet.gapMinor).toBe(75_000);
  });
});

/* ─────────────────────────────────────────────── VAT arithmetic ────────── */

describe("VAT", () => {
  it("takes 12 percent out of a gross amount", () => {
    expect(vatOnGross(11_200, 1200)).toEqual({ netMinor: 10_000, vatMinor: 1_200 });
  });

  it("adds 12 percent on top of a net amount", () => {
    expect(vatOnNet(10_000, 1200)).toEqual({ netMinor: 10_000, vatMinor: 1_200, grossMinor: 11_200 });
  });

  it("leaves an exempt gift whole", () => {
    expect(vatOnGross(50_000, 0)).toEqual({ netMinor: 50_000, vatMinor: 0 });
  });

  it("rounds to the centavo, never to a float", () => {
    const { vatMinor } = vatOnNet(1_005, 1200);
    expect(Number.isInteger(vatMinor)).toBe(true);
    expect(vatMinor).toBe(121);
  });

  it("reads basis points as a percentage", () => {
    expect(formatRateBp(1200)).toBe("12.00%");
  });
});

/* ─────────────────────────────────────── official documents ───────────── */

describe("official receipt series", () => {
  const base = { documentKind: "official-receipt" as const, prefix: "JCFB-OR", nextNumber: 1, padding: 6, isActive: true };

  it("is not an official document without an Authority to Print", () => {
    expect(documentSeriesError(base)).toContain("Authority to Print");
    expect(isOfficialDocument(base)).toBe(false);
  });

  it("is official once the ATP and a prefix are on file", () => {
    const series = { ...base, atpNo: "AU-026-0001-00012" };
    expect(documentSeriesError(series)).toBeUndefined();
    expect(isOfficialDocument(series)).toBe(true);
  });

  it("numbers receipts with the prefix and the padding BIR printed", () => {
    expect(allocateDocumentNumber({ ...base, atpNo: "AU-1", nextNumber: 7 })).toEqual({
      number: 7,
      formatted: "JCFB-OR000007",
      nextNumber: 8,
    });
  });
});

/* ───────────────────────────────────────────── BIR deadlines ───────────── */

describe("BIR periods and deadlines", () => {
  it("puts May inside Q2 and due on 25 July", () => {
    expect(birPeriodFor("2550Q", "2026-05-15")).toEqual({
      label: "2026-Q2",
      start: "2026-04-01",
      end: "2026-06-30",
      dueDate: "2026-07-25",
    });
  });

  it("gives the quarterly income tax return two months, not one", () => {
    expect(birPeriodFor("1701Q", "2026-02-10")?.dueDate).toBe("2026-05-15");
  });

  it("gives the monthly withholding return the 10th of the next month", () => {
    expect(birPeriodFor("1601C", "2026-03-05")).toEqual({
      label: "2026-03",
      start: "2026-03-01",
      end: "2026-03-31",
      dueDate: "2026-04-10",
    });
  });

  it("puts the annual income tax return on 15 April of the next year", () => {
    expect(birPeriodFor("1701", "2026-08-01")?.dueDate).toBe("2027-04-15");
  });

  it("ends a quarter on the real last day of the month", () => {
    expect(birPeriodFor("2551Q", "2026-02-01")?.end).toBe("2026-03-31");
  });

  it("gives twelve monthly periods and four quarterly ones in a year", () => {
    expect(birPeriodsForYear("2550M", 2026)).toHaveLength(12);
    expect(birPeriodsForYear("2550Q", 2026).map((period) => period.label)).toEqual([
      "2026-Q1",
      "2026-Q2",
      "2026-Q3",
      "2026-Q4",
    ]);
    expect(birPeriodsForYear("1701", 2026)).toHaveLength(1);
  });

  it("does not invent a calendar for a form it does not know", () => {
    expect(birPeriodFor("9999", "2026-01-01")).toBeUndefined();
    expect(birPeriodsForYear("9999", 2026)).toEqual([]);
  });
});

/* ────────────────────────────────────────── readiness checklist ────────── */

describe("birReadiness", () => {
  const blank = {
    registeredName: null,
    tin: null,
    rdoCode: null,
    exemptionBasis: null,
    taxCodeCount: 4,
    taxCodesWithSource: 4,
    officialSeriesReady: false,
    ledgerBalanced: true,
    journalEntryCount: 10,
    openFilings: 0,
    overdueFilings: 0,
    lastExportPeriod: null,
  };

  it("never assumes a church is tax exempt", () => {
    const items = birReadiness(blank);
    const exemption = items.find((item) => item.id === "exemption");
    expect(exemption?.status).toBe("pending");
    expect(exemption?.detail).toContain("not automatically exempt");
  });

  it("blocks filing until the BIR identity is recorded", () => {
    expect(birReadiness(blank).find((item) => item.id === "identity")?.status).toBe("blocked");
  });

  it("is satisfied once the identity, the basis and the ATP are on file", () => {
    const items = birReadiness({
      ...blank,
      registeredName: "Jesus Christ Forever Blessed Church",
      tin: "000-000-000-00000",
      rdoCode: "026",
      exemptionBasis: "Certificate of Exemption 2303 dated 2026-01-05",
      officialSeriesReady: true,
      lastExportPeriod: "2026-01",
    });
    expect(items.filter((item) => item.status !== "ok")).toEqual([]);
  });

  it("flags an overdue return ahead of an open one", () => {
    expect(birReadiness({ ...blank, overdueFilings: 2 }).find((item) => item.id === "filings")?.status).toBe("blocked");
    expect(birReadiness({ ...blank, openFilings: 1 }).find((item) => item.id === "filings")?.status).toBe("pending");
  });

  it("blocks a return built on books that do not balance", () => {
    expect(birReadiness({ ...blank, ledgerBalanced: false }).find((item) => item.id === "balanced")?.status).toBe("blocked");
  });

  it("says plainly when there is nothing to post yet", () => {
    expect(birReadiness({ ...blank, journalEntryCount: 0 }).find((item) => item.id === "balanced")?.status).toBe("pending");
  });
});

/* ─────────────────────────────────── the QuickBooks hand-off ───────────── */

describe("QuickBooks export", () => {
  it("will not export a month with nothing posted", () => {
    expect(exportBatchError({ periodKey: "2026-01", entries: [] })).toContain("nothing posted");
  });

  it("will not post the same month twice", () => {
    expect(
      exportBatchError({
        periodKey: "2026-01",
        entries: [{ status: "posted" }],
        existing: { periodKey: "2026-01", status: "exported", entryCount: 3 },
      }),
    ).toContain("already exported");
  });

  it("allows a draft batch to be finished", () => {
    expect(
      exportBatchError({
        periodKey: "2026-01",
        entries: [{ status: "posted" }],
        existing: { periodKey: "2026-01", status: "draft", entryCount: 0 },
      }),
    ).toBeUndefined();
  });

  it("writes a journal entry in the shape the QuickBooks API expects", () => {
    const payload = qbJournalEntryPayload({
      entryNo: "JE-2026-0001",
      entryDate: "2026-01-11",
      memo: "Sunday offering",
      lines: [
        { accountCode: "1020", accountName: "Cash in Bank", debitMinor: 123_456, creditMinor: 0 },
        { accountCode: "4010", accountName: "Tithes & Offerings", debitMinor: 0, creditMinor: 123_456 },
      ],
    });
    expect(payload.DocNumber).toBe("JE-2026-0001");
    expect(payload.TxnDate).toBe("2026-01-11");
    expect(payload.Line).toHaveLength(2);
    expect(payload.Line[0]?.JournalEntryLineDetail.PostingType).toBe("Debit");
    expect(payload.Line[1]?.JournalEntryLineDetail.PostingType).toBe("Credit");
    expect(payload.Line[0]?.Amount).toBe(1234.56);
    expect(payload.Line[0]?.JournalEntryLineDetail.AccountRef.value).toBe("1020");
  });

  it("prefers the mapped QuickBooks account id once one exists", () => {
    const payload = qbJournalEntryPayload({
      entryNo: "JE-2026-0002",
      entryDate: "2026-01-12",
      lines: [{ accountCode: "1020", qbAccountId: "35", debitMinor: 100, creditMinor: 0 }],
    });
    expect(payload.Line[0]?.JournalEntryLineDetail.AccountRef.value).toBe("35");
  });
});

/* ──────────────────────────────────── against a real database ──────────── */

let client: Client;

const ddl = [
  `CREATE TABLE churches (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', organization_id TEXT, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT, updated_at TEXT)`,
  `CREATE TABLE funds (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, restriction TEXT NOT NULL DEFAULT 'unrestricted', created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE finance_accounts (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, fund_id TEXT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'bank', opening_balance INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE expenses (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, payee TEXT NOT NULL DEFAULT '', purpose TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Other', amount_minor INTEGER NOT NULL DEFAULT 0, requested_by TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'paid', created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE finance_transactions (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, account_id TEXT, fund_id TEXT, kind TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', memo TEXT, amount_minor INTEGER NOT NULL, occurred_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'posted', source_type TEXT, source_id TEXT, void_reason TEXT, reversal_of TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE ledger_accounts (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, account_class TEXT NOT NULL DEFAULT 'expense', qb_type TEXT NOT NULL DEFAULT 'Expense', normal_side TEXT NOT NULL DEFAULT 'debit', fund_id TEXT, qb_account_id TEXT, qb_account_name TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE journal_entries (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, entry_no TEXT NOT NULL DEFAULT '', entry_date TEXT NOT NULL, memo TEXT, source_type TEXT, source_id TEXT, status TEXT NOT NULL DEFAULT 'posted', reversal_of TEXT, void_reason TEXT, tax_code_id TEXT, document_kind TEXT, document_no TEXT, vatable_minor INTEGER NOT NULL DEFAULT 0, vat_amount_minor INTEGER NOT NULL DEFAULT 0, vat_exempt_minor INTEGER NOT NULL DEFAULT 0, zero_rated_minor INTEGER NOT NULL DEFAULT 0, qb_export_id TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE journal_lines (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, entry_id TEXT NOT NULL, account_id TEXT NOT NULL, fund_id TEXT, debit_minor INTEGER NOT NULL DEFAULT 0, credit_minor INTEGER NOT NULL DEFAULT 0, memo TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE tax_codes (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, rate_bp INTEGER NOT NULL DEFAULT 0, bir_form TEXT, effective_from TEXT NOT NULL, effective_to TEXT, source TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE bir_document_series (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, document_kind TEXT NOT NULL, atp_no TEXT, prefix TEXT NOT NULL DEFAULT '', next_number INTEGER NOT NULL DEFAULT 1, padding INTEGER NOT NULL DEFAULT 6, effective_from TEXT, effective_to TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE bir_filings (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, form_code TEXT NOT NULL, period_label TEXT NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', amount_minor INTEGER NOT NULL DEFAULT 0, reference TEXT, filed_at TEXT, notes TEXT, confirmation_no TEXT, payment_reference TEXT, reviewed_by TEXT, approved_by TEXT, reviewed_at TEXT, approved_at TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE qb_export_batches (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, period_key TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', entry_count INTEGER NOT NULL DEFAULT 0, total_debit_minor INTEGER NOT NULL DEFAULT 0, total_credit_minor INTEGER NOT NULL DEFAULT 0, payload_json TEXT, reference TEXT, exported_at TEXT, pushed_at TEXT, created_at TEXT, updated_at TEXT)`,
];

async function seedFixture(): Promise<void> {
  // Plain inserts, not drizzle: drizzle lists every column the real table has,
  // and this fixture only needs the ones the ledger reads.
  const run = (sql: string, args: (string | number)[]) => client.execute({ sql, args });
  await run("INSERT INTO churches (id, name) VALUES (?, ?)", [CHURCH, "Test Church"]);
  await run("INSERT INTO funds (id, church_id, name, kind) VALUES (?, ?, ?, ?)", ["fnd_general", CHURCH, "General Operating Fund", "general"]);
  await run("INSERT INTO funds (id, church_id, name, kind) VALUES (?, ?, ?, ?)", ["fnd_missions", CHURCH, "Missions & Outreach Fund", "missions"]);
  await run("INSERT INTO finance_accounts (id, church_id, fund_id, name, kind) VALUES (?, ?, ?, ?, ?)", ["acc_bank", CHURCH, "fnd_general", "Bank", "bank"]);
  await run("INSERT INTO finance_accounts (id, church_id, fund_id, name, kind) VALUES (?, ?, ?, ?, ?)", ["acc_cash", CHURCH, "fnd_general", "Petty cash", "petty-cash"]);
  await run("INSERT INTO expenses (id, church_id, category) VALUES (?, ?, ?)", ["exp_hon", CHURCH, "Honorarium"]);

  const txn = (id: string, accountId: string, kind: string, amountMinor: number, sourceType: string, sourceId: string, day: string) =>
    run(
      "INSERT INTO finance_transactions (id, church_id, account_id, fund_id, kind, reference, amount_minor, occurred_at, status, source_type, source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)",
      [id, CHURCH, accountId, "fnd_general", kind, sourceId, amountMinor, day, sourceType, sourceId],
    );

  await txn("txn_1", "acc_bank", "inflow", 500_000, "offering", "ofb_1", "2026-01-11");
  await txn("txn_2", "acc_bank", "outflow", 250_000, "expense", "exp_hon", "2026-01-12");
  // A transfer, exactly as finance.server.ts stores one: two rows, one source.
  await txn("txn_3", "acc_bank", "outflow", 100_000, "transfer", "trf_1", "2026-01-13");
  await txn("txn_4", "acc_cash", "inflow", 100_000, "transfer", "trf_1", "2026-01-13");
}

describe("the books, against a real database", () => {
  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client);
    for (const statement of ddl) await db.run(statement);
    vi.mocked(getDb).mockResolvedValue(db as never);
    await seedFixture();
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  it("gives a new church a full chart of accounts and its tax codes", async () => {
    await ensureLedgerSetup(CHURCH);
    const db = drizzle(client);
    const accounts = await db.select().from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.churchId, CHURCH));
    const codes = await db.select().from(schema.taxCodes).where(eq(schema.taxCodes.churchId, CHURCH));
    expect(accounts.length).toBe(28);
    expect(codes.length).toBe(4);
    // Every rate states where it came from, so nobody has to guess later.
    expect(codes.every((code) => Boolean(code.source))).toBe(true);
  });

  it("is safe to run twice — a church keeps one chart", async () => {
    await ensureLedgerSetup(CHURCH);
    await ensureLedgerSetup(CHURCH);
    const db = drizzle(client);
    const accounts = await db.select().from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.churchId, CHURCH));
    expect(accounts.length).toBe(28);
  });

  it("posts every existing record as a balanced entry", async () => {
    const reply = await postFinanceDocuments(CHURCH);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.data.posted).toBe(3);

    const db = drizzle(client);
    const entries = await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.churchId, CHURCH));
    const lines = await db.select().from(schema.journalLines).where(eq(schema.journalLines.churchId, CHURCH));
    expect(entries).toHaveLength(3);
    const debit = lines.reduce((sum, line) => sum + line.debitMinor, 0);
    const credit = lines.reduce((sum, line) => sum + line.creditMinor, 0);
    expect(debit).toBe(credit);
  });

  it("never books a transfer as income or expense", async () => {
    await postFinanceDocuments(CHURCH);
    const db = drizzle(client);
    const accounts = await db.select().from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.churchId, CHURCH));
    const byId = new Map(accounts.map((account) => [account.id, account]));
    const lines = await db.select().from(schema.journalLines).where(eq(schema.journalLines.churchId, CHURCH));
    const entries = await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.churchId, CHURCH));
    const transferEntry = entries.find((entry) => entry.sourceType === "transfer");
    expect(transferEntry).toBeDefined();
    const transferLines = lines.filter((line) => line.entryId === transferEntry?.id);
    expect(transferLines).toHaveLength(2);
    const classes = transferLines.map((line) => byId.get(line.accountId)?.accountClass);
    expect(classes).toEqual(["asset", "asset"]);
  });

  it("posts nothing twice when it runs again", async () => {
    await postFinanceDocuments(CHURCH);
    const second = await postFinanceDocuments(CHURCH);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data.posted).toBe(0);
    const db = drizzle(client);
    const entries = await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.churchId, CHURCH));
    expect(entries).toHaveLength(3);
  });

  it("leaves the ledger balanced when the statements are read back", async () => {
    await postFinanceDocuments(CHURCH);
    const reply = await loadLedger(CHURCH, { year: 2026, throughMonth: 1 });
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    const { statements } = reply.data;
    const debit = statements.trialBalance.reduce((sum, row) => sum + row.debitMinor, 0);
    const credit = statements.trialBalance.reduce((sum, row) => sum + row.creditMinor, 0);
    expect(debit).toBe(credit);
    expect(statements.totalIncomeMinor).toBe(500_000);
    expect(statements.totalExpenseMinor).toBe(250_000);
    expect(statements.netMinor).toBe(250_000);
    expect(reply.data.readiness.length).toBe(7);
  });

  it("tells the church plainly that it is not automatically exempt", async () => {
    const reply = await loadLedger(CHURCH, { year: 2026, throughMonth: 1 });
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    const exemption = reply.data.readiness.find((item) => item.id === "exemption");
    expect(exemption?.status).toBe("pending");
    expect(reply.data.readinessScore.total).toBe(7);
  });
});
