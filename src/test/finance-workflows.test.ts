import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import {
  allTableDates,
  dayLabel,
  financeSectionIds,
  periodRange,
  resolveTableDateRange,
  sourceBreakdown,
  withinTableDateRange,
  type FinanceSnapshot,
} from "@/features/finance/finance-directory";
import { canReadFinanceSection, financeResource, financeSections, readableFinanceSections } from "@/lib/finance-sections";
import { permissionResources } from "@/features/permissions/permissions-directory";
import { effectiveRegistration, filingEvidenceError } from "@/features/finance/ledger-directory";
import { balanceSummary, isAdvancedTerm, plainTerm } from "@/features/finance/finance-plain-language";
import { loadLedger, saveFiling } from "@/features/finance/ledger.server";

// The five everyday workflows the treasurer is promised, and the two rules that
// keep the tax side honest: whose registration governs, and what evidence a
// "filed" return must carry.
//
// The doors and the two rules are pure, so they are checked directly. The filing
// guard and the registration lookup are checked against a real database, because
// the point of both is what ends up in the rows.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

// The session resolver wants a signed-in person; these tests are about the
// books, so the church is supplied directly and every rule stays real.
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

const CHURCH = "cch_workflows_01";
const ORG = "org_workflows";

/* ───────────────────────────────── the five workflows have five doors ──── */

describe("the five workflows are reachable from the finance screens", () => {
  it("gives money received, money spent and church money their own doors", () => {
    // Tithes and donations are the two halves of money received; expenses is
    // money spent; funds is church money.
    for (const section of ["tithes", "donations", "expenses", "funds"] as const) {
      expect(financeSectionIds).toContain(section);
      expect(financeSections.some((row) => row.id === section)).toBe(true);
    }
  });

  it("keeps the tax centre on the reports grant, so no permission was invented", () => {
    expect(financeSectionIds).toContain("reports");
    // The tax centre opens from the finance overview straight onto the BIR side
    // of the reports. It adds no sub-module and therefore no grant: the access
    // matrix must carry no `finance.tax` key.
    expect(financeSectionIds).not.toContain("tax");
    expect(financeResource("reports")).toBe("finance.reports");
    expect(permissionResources.some((row) => row.id === "finance.tax")).toBe(false);
  });

  it("names every workflow in words a treasurer recognizes", () => {
    const labels = financeSections.map((row) => row.label);
    expect(labels).toContain("Tithes & Offerings");
    expect(labels).toContain("Expenses");
    expect(labels).toContain("Funds & Accounts");
    expect(labels).toContain("Financial Reports");
  });
});

/* ──────────────────────────────── tax opens on an existing grant, not a new one */

describe("the tax centre adds no permission of its own", () => {
  it("is opened by the same grant as financial reports", () => {
    expect(financeResource("reports")).toBe("finance.reports");
  });

  it("gives a person who may read reports the tax centre too", () => {
    const permissions = { "finance.reports": { read: true } };
    expect(canReadFinanceSection("reports", permissions)).toBe(true);
    expect(readableFinanceSections(permissions).map((row) => row.id)).toContain("reports");
  });

  it("keeps the tax centre shut to a person with no reports grant", () => {
    const permissions = { "finance.expenses": { read: true } };
    expect(canReadFinanceSection("reports", permissions)).toBe(false);
    expect(readableFinanceSections(permissions).map((row) => row.id)).not.toContain("reports");
  });
});

/* ──────────────────────────────────────── whose registration governs ───── */

describe("effectiveRegistration", () => {
  const mother = { registeredName: "Jesus Christ Forever Blessed Church", tin: "111-111-111-11111", rdoCode: "026" };

  it("keeps a church's own registration when it holds its own TIN", () => {
    const answer = effectiveRegistration(
      { registeredName: "Yes Team", tin: "222-222-222-22222", rdoCode: "027" },
      mother,
    );
    expect(answer.source).toBe("church");
    expect(answer.tin).toBe("222-222-222-22222");
    expect(answer.registeredName).toBe("Yes Team");
    expect(answer.rdoCode).toBe("027");
  });

  it("inherits the mother organization's registration when the church has no TIN", () => {
    const answer = effectiveRegistration({ registeredName: "Yes Team" }, mother);
    expect(answer.source).toBe("organization");
    expect(answer.tin).toBe(mother.tin);
    expect(answer.registeredName).toBe(mother.registeredName);
    expect(answer.note).toContain("mother organization");
  });

  it("never mixes the two levels — the name goes with its own TIN", () => {
    // A church name beside the organization's TIN would name a taxpayer that
    // does not exist.
    const answer = effectiveRegistration({ registeredName: "Yes Team", rdoCode: "099" }, mother);
    expect(answer.source).toBe("organization");
    expect(answer.registeredName).toBe(mother.registeredName);
    expect(answer.rdoCode).toBe(mother.rdoCode);
  });

  it("treats whitespace as nothing recorded", () => {
    const answer = effectiveRegistration({ registeredName: "  ", tin: "   " }, { tin: "333-333-333-33333" });
    expect(answer.source).toBe("organization");
    expect(answer.tin).toBe("333-333-333-33333");
  });

  it("says plainly when neither level has a registration, and invents no TIN", () => {
    const answer = effectiveRegistration({ registeredName: "Yes Team" }, { registeredName: "Org" });
    expect(answer.source).toBe("none");
    expect(answer.tin).toBeNull();
    expect(answer.note).toContain("No BIR registration");
  });

  it("still works for a church with no organization at all", () => {
    expect(effectiveRegistration({ tin: "444-444-444-44444" }).source).toBe("church");
    expect(effectiveRegistration({ tin: "444-444-444-44444" }, null).source).toBe("church");
    expect(effectiveRegistration({}).source).toBe("none");
  });
});

/* ───────────────────────────────── a filed return needs evidence ───────── */

describe("filingEvidenceError", () => {
  const complete = {
    status: "filed" as const,
    filedAt: "2026-03-15",
    confirmationNo: "EFPS-2026-000123",
    reviewedBy: "Deacon Reyes",
    approvedBy: "Pastor Cruz",
  };

  it("asks nothing of a return that is still open or not required", () => {
    expect(filingEvidenceError({ status: "open" })).toBeUndefined();
    expect(filingEvidenceError({ status: "not-required" })).toBeUndefined();
  });

  it("refuses a filed return with no date, because a form is not a filing", () => {
    expect(filingEvidenceError({ ...complete, filedAt: "" })).toContain("date");
    expect(filingEvidenceError({ ...complete, filedAt: "15/03/2026" })).toContain("date");
  });

  it("refuses a filed return with no BIR confirmation number", () => {
    expect(filingEvidenceError({ ...complete, confirmationNo: "  " })).toContain("confirmation number");
  });

  it("refuses a filed return nobody reviewed or approved", () => {
    expect(filingEvidenceError({ ...complete, reviewedBy: "" })).toContain("reviewed");
    expect(filingEvidenceError({ ...complete, approvedBy: "" })).toContain("approved");
  });

  it("refuses one person reviewing and approving the same return", () => {
    const answer = filingEvidenceError({ ...complete, approvedBy: "deacon reyes" });
    expect(answer).toContain("cannot also approve");
  });

  it("accepts a fully evidenced filing", () => {
    expect(filingEvidenceError(complete)).toBeUndefined();
  });

  it("needs a payment reference once a return is marked paid", () => {
    expect(filingEvidenceError({ ...complete, status: "paid" })).toContain("payment reference");
    expect(filingEvidenceError({ ...complete, status: "paid", paymentReference: "ADV-9912" })).toBeUndefined();
  });
});

/* ──────────────────────────────────── against a real database ──────────── */

let client: Client;

const ddl = [
  `CREATE TABLE organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', slug TEXT NOT NULL DEFAULT '', governance TEXT NOT NULL DEFAULT 'centralized', headquarters_church_id TEXT, description TEXT, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT, country_code TEXT, status TEXT NOT NULL DEFAULT 'active', created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE churches (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', organization_id TEXT, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE funds (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, restriction TEXT NOT NULL DEFAULT 'unrestricted', created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE ledger_accounts (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, account_class TEXT NOT NULL DEFAULT 'expense', qb_type TEXT NOT NULL DEFAULT 'Expense', normal_side TEXT NOT NULL DEFAULT 'debit', fund_id TEXT, qb_account_id TEXT, qb_account_name TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE journal_entries (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, entry_no TEXT NOT NULL DEFAULT '', entry_date TEXT NOT NULL, memo TEXT, source_type TEXT, source_id TEXT, status TEXT NOT NULL DEFAULT 'posted', reversal_of TEXT, void_reason TEXT, tax_code_id TEXT, document_kind TEXT, document_no TEXT, vatable_minor INTEGER NOT NULL DEFAULT 0, vat_amount_minor INTEGER NOT NULL DEFAULT 0, vat_exempt_minor INTEGER NOT NULL DEFAULT 0, zero_rated_minor INTEGER NOT NULL DEFAULT 0, qb_export_id TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE journal_lines (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, entry_id TEXT NOT NULL, account_id TEXT NOT NULL, fund_id TEXT, debit_minor INTEGER NOT NULL DEFAULT 0, credit_minor INTEGER NOT NULL DEFAULT 0, memo TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE tax_codes (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, rate_bp INTEGER NOT NULL DEFAULT 0, bir_form TEXT, effective_from TEXT NOT NULL, effective_to TEXT, source TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE bir_document_series (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, document_kind TEXT NOT NULL, atp_no TEXT, prefix TEXT NOT NULL DEFAULT '', next_number INTEGER NOT NULL DEFAULT 1, padding INTEGER NOT NULL DEFAULT 6, effective_from TEXT, effective_to TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE bir_filings (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, form_code TEXT NOT NULL, period_label TEXT NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', amount_minor INTEGER NOT NULL DEFAULT 0, reference TEXT, filed_at TEXT, notes TEXT, confirmation_no TEXT, payment_reference TEXT, reviewed_by TEXT, approved_by TEXT, reviewed_at TEXT, approved_at TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE TABLE qb_export_batches (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, period_key TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', entry_count INTEGER NOT NULL DEFAULT 0, total_debit_minor INTEGER NOT NULL DEFAULT 0, total_credit_minor INTEGER NOT NULL DEFAULT 0, payload_json TEXT, reference TEXT, exported_at TEXT, pushed_at TEXT, created_at TEXT, updated_at TEXT)`,
];

async function seedChurch(): Promise<void> {
  // Plain inserts, not drizzle: drizzle lists every column the real table has,
  // and this fixture only needs the ones the ledger reads.
  const run = (sql: string, args: (string | number)[]) => client.execute({ sql, args });
  await run(
    "INSERT INTO organizations (id, name, slug, bir_registered_name, bir_tin, bir_rdo_code) VALUES (?, ?, ?, ?, ?, ?)",
    [ORG, "Jesus Christ Forever Blessed Church", "jcfbc", "Jesus Christ Forever Blessed Church", "111-111-111-11111", "026"],
  );
  // The daughter: no TIN of its own, so it stands under the mother's registration.
  await run("INSERT INTO churches (id, name, organization_id) VALUES (?, ?, ?)", [CHURCH, "Yes Team", ORG]);
}

describe("the books, against a real database", () => {
  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client);
    for (const statement of ddl) await db.run(statement);
    vi.mocked(getDb).mockResolvedValue(db as never);
    await seedChurch();
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  it("reads the mother organization's registration for a church with no TIN", async () => {
    const reply = await loadLedger(CHURCH);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.data.registration.source).toBe("organization");
    expect(reply.data.registration.tin).toBe("111-111-111-11111");
    expect(reply.data.registration.rdoCode).toBe("026");
    // The church's own fields stay empty — nothing was copied into them.
    expect(reply.data.identity.tin).toBeNull();
  });

  it("switches to the church's own registration the moment it records a TIN", async () => {
    await client.execute({
      sql: "UPDATE churches SET bir_registered_name = ?, bir_tin = ?, bir_rdo_code = ? WHERE id = ?",
      args: ["Yes Team", "222-222-222-22222", "027", CHURCH],
    });
    const reply = await loadLedger(CHURCH);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.data.registration.source).toBe("church");
    expect(reply.data.registration.tin).toBe("222-222-222-22222");
  });

  it("refuses to mark a return filed with nothing behind it", async () => {
    const reply = await saveFiling(CHURCH, {
      formCode: "1601C",
      periodLabel: "2026-01",
      status: "filed",
      amountMinor: 0,
    });
    expect(reply.ok).toBe(false);
    if (reply.ok) return;
    expect(reply.error).toContain("date");

    // Nothing was written, so the calendar still shows the return as open.
    const rows = await client.execute("SELECT status FROM bir_filings WHERE church_id = ?");
    expect(rows.rows.length).toBe(0);
  });

  it("refuses one person as both reviewer and approver", async () => {
    const reply = await saveFiling(CHURCH, {
      formCode: "1601C",
      periodLabel: "2026-01",
      status: "filed",
      amountMinor: 0,
      filedDate: "2026-02-10",
      confirmationNo: "EFPS-1",
      reviewedBy: "Deacon Reyes",
      approvedBy: "Deacon Reyes",
    });
    expect(reply.ok).toBe(false);
    if (reply.ok) return;
    expect(reply.error).toContain("cannot also approve");
  });

  it("stores the evidence when it is given, dated the day the BIR received it", async () => {
    const reply = await saveFiling(CHURCH, {
      formCode: "1601C",
      periodLabel: "2026-01",
      status: "filed",
      amountMinor: 12_500,
      filedDate: "2026-02-10",
      confirmationNo: "EFPS-2026-000123",
      reviewedBy: "Deacon Reyes",
      approvedBy: "Pastor Cruz",
    });
    expect(reply.ok).toBe(true);

    const rows = await client.execute(
      "SELECT status, filed_at, confirmation_no, reviewed_by, approved_by, amount_minor FROM bir_filings WHERE church_id = ?",
      [CHURCH],
    );
    const row = rows.rows[0] as Record<string, unknown>;
    expect(row["status"]).toBe("filed");
    // The date filed, not the moment the row happened to be saved.
    expect(row["filed_at"]).toBe("2026-02-10");
    expect(row["confirmation_no"]).toBe("EFPS-2026-000123");
    expect(row["reviewed_by"]).toBe("Deacon Reyes");
    expect(row["approved_by"]).toBe("Pastor Cruz");
    expect(row["amount_minor"]).toBe(12_500);
  });

  it("keeps marking a return not-required open to anyone, with no evidence", async () => {
    const reply = await saveFiling(CHURCH, {
      formCode: "1601C",
      periodLabel: "2026-01",
      status: "not-required",
      amountMinor: 0,
    });
    expect(reply.ok).toBe(true);
  });
});

/* ─────────────────── where the money came from, and where it went ─────── */

// The dashboard groups the ledger's own source labels rather than asking the
// treasurer to tag a movement twice, so the rule that decides what counts as
// income is worth pinning: a transfer and an adjustment are not income, an
// unposted row is not money, and a period with nothing in it returns no rows
// rather than a share divided by zero.

describe("the dashboard breakdown", () => {
  const range = { period: "month" as const, start: "2026-02-01", end: "2026-02-28", label: "This month" };

  /** Only `transactions` is read, so the rest of the snapshot is not needed. */
  function snapshotOf(transactions: Record<string, unknown>[]): FinanceSnapshot {
    return { transactions } as unknown as FinanceSnapshot;
  }

  function posted(source: string, amountMinor: number, day = "2026-02-01", kind = "inflow") {
    return {
      id: `txn_${source}_${day}`,
      occurredAt: day,
      kind,
      amountMinor,
      status: "posted",
      reference: `REF-${source}`,
      sourceType: source,
    };
  }

  it("groups income by the source the ledger recorded, biggest first", () => {
    const rows = sourceBreakdown(
      snapshotOf([posted("offering", 5_000), posted("donation", 3_000, "2026-02-08"), posted("offering", 2_000, "2026-02-15")]),
      range,
      "inflow",
    );
    expect(rows.map((row) => row.key)).toEqual(["offering", "donation"]);
    expect(rows[0]?.minor).toBe(7_000);
    expect(rows[0]?.share).toBe(70);
    expect(rows[0]?.label).toBe("Offerings");
  });

  it("leaves out a transfer and an adjustment, which are not income", () => {
    const rows = sourceBreakdown(
      snapshotOf([posted("offering", 5_000), posted("transfer", 9_000), posted("adjustment", 1_000)]),
      range,
      "inflow",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.minor).toBe(5_000);
  });

  it("ignores a movement outside the period and one that was never posted", () => {
    const rows = sourceBreakdown(
      snapshotOf([
        posted("offering", 5_000),
        posted("offering", 8_000, "2026-01-31"),
        { ...posted("offering", 4_000, "2026-02-10"), status: "void" },
      ]),
      range,
      "inflow",
    );
    expect(rows[0]?.minor).toBe(5_000);
  });

  it("names a source it has no label for instead of showing a bare key", () => {
    const rows = sourceBreakdown(
      snapshotOf([posted("sinking-fund", 1_000, "2026-02-01", "outflow")]),
      range,
      "outflow",
    );
    expect(rows[0]?.label).toBe("Sinking fund");
  });

  it("returns no rows for an empty period rather than dividing by zero", () => {
    expect(sourceBreakdown(snapshotOf([]), range, "inflow")).toEqual([]);
  });
});

// The words on the screen. A treasurer records money, not bookkeeping: these
// check that the jargon was actually routed somewhere instead of being relabelled
// into something untrue.
describe("everyday words for a treasurer", () => {
  it("calls the balance check a balance check", () => {
    expect(plainTerm("Trial Balance")).toBe("Balance check");
  });

  it("calls the chart of accounts financial accounts", () => {
    expect(plainTerm("Chart of accounts")).toBe("Financial accounts");
    expect(plainTerm("Chart of Accounts")).toBe("Financial accounts");
  });

  it("leaves a word nobody decided about alone instead of inventing one", () => {
    expect(plainTerm("Income statement")).toBe("Income statement");
  });

  it("keeps debit and credit behind the advanced section rather than calling them money in and out", () => {
    // A debit can raise an expense, so renaming it "money out" would be a lie.
    expect(isAdvancedTerm("Debit")).toBe(true);
    expect(isAdvancedTerm("Credits")).toBe(true);
    expect(plainTerm("Debit")).not.toBe("Money out");
  });

  it("says the two sides match when every peso is accounted for", () => {
    const text = balanceSummary(120_000, 120_000);
    expect(text).toContain("accounted for");
    expect(text.toLowerCase()).not.toContain("debit");
  });

  it("names the gap in pesos when the books do not balance", () => {
    const text = balanceSummary(120_000, 119_750);
    expect(text).toContain("2.50");
    expect(text).toContain("do not file");
  });

  it("says there is nothing to check when nothing is posted", () => {
    expect(balanceSummary(0, 0)).toContain("nothing to check");
  });
});

// A list is read one stretch of time at a time: "the March offerings", or "the
// 3rd to the 14th for the auditor". These check the rule that decides which rows
// qualify, because a date filter that is off by a day or quietly counts an
// undated row is how a monthly total gets quoted wrong.
describe("the date range on a list", () => {
  const today = new Date(2026, 3, 15); // 15 April 2026, local time.

  it("shows every row, dated or not, until a range is chosen", () => {
    const range = resolveTableDateRange(allTableDates, today);
    expect(range.start).toBeNull();
    expect(range.end).toBeNull();
    expect(range.label).toBe("All dates");
    expect(withinTableDateRange("2026-04-02", range)).toBe(true);
    // An undated row is still a row when nothing has been filtered out.
    expect(withinTableDateRange(undefined, range)).toBe(true);
  });

  it("uses the same month the cockpit uses", () => {
    const range = resolveTableDateRange({ preset: "month" }, today);
    const cockpit = periodRange("month", today);
    expect(range.start).toBe(cockpit.start);
    expect(range.end).toBe(cockpit.end);
    expect(range.label).toBe("This month");
  });

  it("includes both ends of the range", () => {
    const range = resolveTableDateRange(
      { preset: "custom", from: "2026-04-03", to: "2026-04-05" },
      today,
    );
    expect(withinTableDateRange("2026-04-03", range)).toBe(true);
    expect(withinTableDateRange("2026-04-05", range)).toBe(true);
    expect(withinTableDateRange("2026-04-02", range)).toBe(false);
    expect(withinTableDateRange("2026-04-06", range)).toBe(false);
  });

  it("leaves an undated row out of a bounded range instead of counting it", () => {
    const range = resolveTableDateRange({ preset: "month" }, today);
    expect(withinTableDateRange(undefined, range)).toBe(false);
    expect(withinTableDateRange("", range)).toBe(false);
    expect(withinTableDateRange("not a date", range)).toBe(false);
  });

  it("compares only the day, so a timestamp on the last day still matches", () => {
    const range = resolveTableDateRange(
      { preset: "custom", from: "2026-04-30", to: "2026-04-30" },
      today,
    );
    expect(withinTableDateRange("2026-04-30T23:45:00.000Z", range)).toBe(true);
  });

  it("swaps the ends typed the wrong way round and says which it used", () => {
    const range = resolveTableDateRange(
      { preset: "custom", from: "2026-04-20", to: "2026-04-04" },
      today,
    );
    expect(range.start).toBe("2026-04-04");
    expect(range.end).toBe("2026-04-20");
    // The button repeats this, so what the screen claims is what it shows.
    expect(range.label).toBe("4 Apr 2026 – 20 Apr 2026");
  });

  it("keeps one side open when only one date is typed", () => {
    const openEnded = resolveTableDateRange({ preset: "custom", from: "2026-01-01" }, today);
    expect(openEnded.start).toBe("2026-01-01");
    expect(openEnded.end).toBeNull();
    expect(withinTableDateRange("2030-09-09", openEnded)).toBe(true);
    expect(withinTableDateRange("2025-12-31", openEnded)).toBe(false);
    expect(openEnded.label).toBe("On or after 1 Jan 2026");
  });

  it("treats a custom range with no dates at all as every date", () => {
    const range = resolveTableDateRange({ preset: "custom", from: "", to: "" }, today);
    expect(range.start).toBeNull();
    expect(range.end).toBeNull();
    expect(range.label).toBe("Custom range");
  });

  it("rolls last month back into the previous year", () => {
    const january = new Date(2026, 0, 10);
    const range = resolveTableDateRange({ preset: "last-month" }, january);
    expect(range.start).toBe("2025-12-01");
    expect(range.end).toBe("2025-12-31");
  });

  it("reads a stored date back in plain words", () => {
    expect(dayLabel("2026-04-04")).toBe("4 Apr 2026");
    expect(dayLabel("2026-12-31T08:00:00Z")).toBe("31 Dec 2026");
    // Malformed input is shown rather than hidden, so a bad date is visible.
    expect(dayLabel("nonsense")).toBe("nonsense");
  });
});
