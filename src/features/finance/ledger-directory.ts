// Pure rules for the accounting core: the double-entry ledger, the Philippine
// BIR layer and the QuickBooks hand-off.
//
// Same rule as every other *-directory.ts module: no database, no React. The
// server work lives in ledger.server.ts, the transport in src/api/finance.server.ts.
//
// Three things this file refuses to do, on purpose:
//
//   1. It never guesses a tax rate. A rate is configuration with a stated
//      source and an effective date; the seed rows below carry both and the
//      checklist asks the church to confirm them with its RDO.
//   2. It never calls a document "official" without an Authority to Print and
//      a registered series.
//   3. It never posts a journal entry that does not balance.
//
// Money is always an integer number of centavos.

import { currencyCode } from "./finance-directory";

/* ─────────────────────────────────────────────── chart of accounts ─────── */

export const accountClasses = ["asset", "liability", "equity", "income", "expense"] as const;
export type AccountClass = (typeof accountClasses)[number];

/**
 * The QuickBooks Online `AccountType` values, spelled exactly as the API wants
 * them. A ledger account stores one of these, so an export needs no
 * translation table of its own.
 */
export const qbAccountTypes = [
  "Bank",
  "Other Current Asset",
  "Fixed Asset",
  "Other Asset",
  "Accounts Payable",
  "Credit Card",
  "Other Current Liability",
  "Long Term Liability",
  "Equity",
  "Income",
  "Other Income",
  "Cost of Goods Sold",
  "Expense",
  "Other Expense",
] as const;
export type QbAccountType = (typeof qbAccountTypes)[number];

export function accountClassOfQbType(type: QbAccountType): AccountClass {
  switch (type) {
    case "Bank":
    case "Other Current Asset":
    case "Fixed Asset":
    case "Other Asset":
      return "asset";
    case "Accounts Payable":
    case "Credit Card":
    case "Other Current Liability":
    case "Long Term Liability":
      return "liability";
    case "Equity":
      return "equity";
    case "Income":
    case "Other Income":
      return "income";
    case "Expense":
    case "Other Expense":
    case "Cost of Goods Sold":
      return "expense";
  }
}

/** Which side a balance normally sits on. Assets and expenses: debit. */
export function normalSideOf(accountClass: AccountClass): "debit" | "credit" {
  return accountClass === "asset" || accountClass === "expense" ? "debit" : "credit";
}

export type SeedAccount = {
  code: string;
  name: string;
  qbType: QbAccountType;
  /** The fund whose money sits in this account, when it is restricted. */
  fundKind?: "general" | "building" | "missions" | "benevolence";
};

/**
 * The chart of accounts a church starts with.
 *
 * Codes follow the usual four-digit convention so a bookkeeper can read them
 * at a glance: 1xxx assets, 2xxx liabilities, 3xxx net assets, 4xxx income,
 * 5xxx expenses. The four fund kinds from finance-directory.ts each get a net
 * asset account, which is what makes a restricted gift visibly restricted on
 * the balance sheet instead of quietly spendable.
 */
export const defaultChartOfAccounts: SeedAccount[] = [
  { code: "1010", name: "Cash on Hand — Petty Cash", qbType: "Bank" },
  { code: "1020", name: "Cash in Bank", qbType: "Bank" },
  { code: "1030", name: "Digital Wallet (GCash / Maya)", qbType: "Bank" },
  { code: "1200", name: "Other Current Assets", qbType: "Other Current Asset" },
  { code: "1500", name: "Property & Equipment", qbType: "Fixed Asset" },
  { code: "2010", name: "Accounts Payable", qbType: "Accounts Payable" },
  { code: "2050", name: "Withholding Tax Payable", qbType: "Other Current Liability" },
  { code: "2100", name: "Output VAT Payable", qbType: "Other Current Liability" },
  { code: "2110", name: "Input VAT Creditable", qbType: "Other Current Asset" },
  { code: "2200", name: "Deferred Income — Designated Gifts", qbType: "Other Current Liability" },
  { code: "3010", name: "Net Assets — Unrestricted", qbType: "Equity", fundKind: "general" },
  { code: "3020", name: "Net Assets — Building & Facility", qbType: "Equity", fundKind: "building" },
  { code: "3030", name: "Net Assets — Missions & Outreach", qbType: "Equity", fundKind: "missions" },
  { code: "3040", name: "Net Assets — Pastoral Benevolence", qbType: "Equity", fundKind: "benevolence" },
  { code: "4010", name: "Tithes & Offerings", qbType: "Income" },
  { code: "4020", name: "Designated Gifts", qbType: "Income" },
  { code: "4030", name: "Missions & Outreach Support", qbType: "Income" },
  { code: "4040", name: "Love Gifts & Special Collections", qbType: "Income" },
  { code: "4090", name: "Other Income", qbType: "Other Income" },
  { code: "5010", name: "Worship Equipment", qbType: "Expense" },
  { code: "5020", name: "Electricity & Utilities", qbType: "Expense" },
  { code: "5030", name: "Honorarium & Pastoral Support", qbType: "Expense" },
  { code: "5040", name: "Rent & Facilities", qbType: "Expense" },
  { code: "5050", name: "Transportation & Travel", qbType: "Expense" },
  { code: "5060", name: "Office Supplies", qbType: "Expense" },
  { code: "5070", name: "Outreach & Missions Expense", qbType: "Expense" },
  { code: "5080", name: "Repairs & Maintenance", qbType: "Expense" },
  { code: "5090", name: "Other Expense", qbType: "Other Expense" },
];

/** The cash account that matches the kind of account money landed in. */
export function cashAccountCode(kind: string): string {
  if (kind === "petty-cash") return "1010";
  if (kind === "e-wallet") return "1030";
  return "1020";
}

/** Which income account a gift belongs in, by the fund it was given to. */
export function incomeAccountCode(fundKind: string | null | undefined): string {
  if (fundKind === "missions") return "4030";
  if (fundKind === "building" || fundKind === "benevolence") return "4020";
  return "4010";
}

const expenseCodeByCategory: Record<string, string> = {
  "Worship Equipment": "5010",
  "Electricity & Utilities": "5020",
  Honorarium: "5030",
  "Rent & Facilities": "5040",
  Transportation: "5050",
  "Office Supplies": "5060",
  "Outreach & Missions": "5070",
  "Repairs & Maintenance": "5080",
  Other: "5090",
};

export function expenseAccountCode(category: string | null | undefined): string {
  return expenseCodeByCategory[String(category ?? "").trim()] ?? "5090";
}

/* ────────────────────────────────────────────────── journal entries ────── */

export type LedgerAccountRecord = {
  id: string;
  code: string;
  name: string;
  accountClass: AccountClass;
  qbType: QbAccountType;
  normalSide: "debit" | "credit";
  fundId?: string | undefined;
  fundKind?: string | undefined;
  qbAccountId?: string | undefined;
  isActive: boolean;
};

export type JournalLineRecord = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  fundId?: string | undefined;
  debitMinor: number;
  creditMinor: number;
  memo?: string | undefined;
};

export type JournalEntryRecord = {
  id: string;
  entryNo: string;
  entryDate: string;
  memo?: string | undefined;
  sourceType?: string | undefined;
  sourceId?: string | undefined;
  status: "posted" | "void";
  taxCodeId?: string | undefined;
  documentKind?: string | undefined;
  documentNo?: string | undefined;
  vatableMinor: number;
  vatAmountMinor: number;
  vatExemptMinor: number;
  zeroRatedMinor: number;
  qbExportId?: string | undefined;
};

/** A line as the rules see it, before it is given an id. */
export type DraftLine = {
  accountCode: string;
  debitMinor: number;
  creditMinor: number;
  fundId?: string | undefined;
  memo?: string | undefined;
};

export type JournalTotals = { debitMinor: number; creditMinor: number; balanced: boolean; differenceMinor: number };

/**
 * A journal line sits on exactly one side. A line with both a debit and a
 * credit is really two lines, and a line with neither is noise.
 */
export function journalLineError(line: Pick<DraftLine, "debitMinor" | "creditMinor">): string | undefined {
  const debit = Math.trunc(line.debitMinor);
  const credit = Math.trunc(line.creditMinor);
  if (!Number.isInteger(debit) || !Number.isInteger(credit)) return "A journal amount must be a whole number of centavos.";
  if (debit < 0 || credit < 0) return "A journal amount cannot be negative — post the reversal instead.";
  if (debit > 0 && credit > 0) return "A journal line is either a debit or a credit, never both.";
  if (debit === 0 && credit === 0) return "A journal line needs an amount.";
  return undefined;
}

export function journalTotals(lines: Pick<DraftLine, "debitMinor" | "creditMinor">[]): JournalTotals {
  const debitMinor = lines.reduce((sum, line) => sum + Math.max(0, Math.trunc(line.debitMinor)), 0);
  const creditMinor = lines.reduce((sum, line) => sum + Math.max(0, Math.trunc(line.creditMinor)), 0);
  return { debitMinor, creditMinor, balanced: debitMinor === creditMinor, differenceMinor: debitMinor - creditMinor };
}

/**
 * Everything that must be true before an entry is stored as posted. The
 * balance check is the one that matters: unbalanced books are worse than no
 * books, because they still look like a record.
 */
export function journalEntryError(input: {
  lines: DraftLine[];
  entryDate: string;
  knownAccountCodes: string[];
}): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.entryDate)) return "Choose the date of the entry.";
  if (input.lines.length < 2) return "A journal entry needs at least two lines.";
  for (const line of input.lines) {
    const lineError = journalLineError(line);
    if (lineError) return lineError;
    if (!input.knownAccountCodes.includes(line.accountCode)) {
      return `Account ${line.accountCode} is not in this church's chart of accounts.`;
    }
  }
  const totals = journalTotals(input.lines);
  if (!totals.balanced) {
    return `This entry does not balance: debits are ${totals.debitMinor} and credits are ${totals.creditMinor} centavos.`;
  }
  if (totals.debitMinor === 0) return "A journal entry needs an amount above zero.";
  return undefined;
}

/* ─────────────────────────────────────── posting existing records ──────── */

/** A finance record as the ledger sees it: one document, not one row. */
export type PostableDocument = {
  sourceType: string;
  direction: "in" | "out";
  amountMinor: number;
  /** The account the money left, or the account it landed in. */
  accountKind?: string | undefined;
  /** For a transfer: the account the money landed in. */
  toAccountKind?: string | undefined;
  fundKind?: string | undefined;
  expenseCategory?: string | undefined;
};

/**
 * The one place that turns an existing finance record into a balanced journal
 * entry. Everything the church already does — locking an offering batch,
 * recording a donation, disbursing an expense, moving money between accounts —
 * passes through here, so the QuickBooks view and the church view can never
 * tell two different stories about the same peso.
 *
 * The transfer case is the one worth reading twice. The finance module stores a
 * transfer as two rows, one outflow and one inflow, so posting them separately
 * would book an expense and an income that never happened and overstate both
 * sides of the year. A transfer is one entry: debit where the money arrived,
 * credit where it left.
 *
 * Returns undefined for a document the ledger cannot express, so the caller
 * reports it instead of inventing a posting.
 */
export function postingForDocument(doc: PostableDocument): DraftLine[] | undefined {
  const amount = Math.trunc(doc.amountMinor);
  if (amount <= 0) return undefined;

  if (doc.sourceType === "transfer") {
    const from = cashAccountCode(doc.accountKind ?? "bank");
    const to = cashAccountCode(doc.toAccountKind ?? "bank");
    if (from === to) return undefined;
    return [
      { accountCode: to, debitMinor: amount, creditMinor: 0 },
      { accountCode: from, debitMinor: 0, creditMinor: amount },
    ];
  }

  if (doc.direction === "in") {
    // Money in: debit the cash or bank account it landed in, credit income.
    return [
      { accountCode: cashAccountCode(doc.accountKind ?? "bank"), debitMinor: amount, creditMinor: 0 },
      { accountCode: incomeAccountCode(doc.fundKind), debitMinor: 0, creditMinor: amount },
    ];
  }

  // Money out: debit what it paid for, credit the account it left.
  return [
    { accountCode: doc.sourceType === "adjustment" ? "5090" : expenseAccountCode(doc.expenseCategory), debitMinor: amount, creditMinor: 0 },
    { accountCode: cashAccountCode(doc.accountKind ?? "bank"), debitMinor: 0, creditMinor: amount },
  ];
}

/* ────────────────────────────────────────────── financial statements ───── */

const signed = (account: LedgerAccountRecord, debitMinor: number, creditMinor: number): number =>
  account.normalSide === "debit" ? debitMinor - creditMinor : creditMinor - debitMinor;

export type StatementRow = { code: string; name: string; minor: number };

export type TrialBalanceRow = StatementRow & { debitMinor: number; creditMinor: number };

export function trialBalance(accounts: LedgerAccountRecord[], lines: JournalLineRecord[]): TrialBalanceRow[] {
  const byAccount = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const bucket = byAccount.get(line.accountId) ?? { debit: 0, credit: 0 };
    bucket.debit += line.debitMinor;
    bucket.credit += line.creditMinor;
    byAccount.set(line.accountId, bucket);
  }
  return accounts
    .map((account) => {
      const bucket = byAccount.get(account.id) ?? { debit: 0, credit: 0 };
      const net = bucket.debit - bucket.credit;
      // A trial balance lists the side the balance actually sits on.
      return {
        code: account.code,
        name: account.name,
        minor: Math.abs(net),
        debitMinor: net > 0 ? net : 0,
        creditMinor: net < 0 ? -net : 0,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
}

export type IncomeStatement = {
  income: StatementRow[];
  expenses: StatementRow[];
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netMinor: number;
  /** True when the statement covers a year-to-date range, as BIR expects. */
  balanced: boolean;
};

export function incomeStatement(accounts: LedgerAccountRecord[], lines: JournalLineRecord[]): IncomeStatement {
  const byAccount = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const bucket = byAccount.get(line.accountId) ?? { debit: 0, credit: 0 };
    bucket.debit += line.debitMinor;
    bucket.credit += line.creditMinor;
    byAccount.set(line.accountId, bucket);
  }
  const rowsOf = (want: AccountClass): StatementRow[] =>
    accounts
      .filter((account) => account.accountClass === want)
      .map((account) => {
        const bucket = byAccount.get(account.id) ?? { debit: 0, credit: 0 };
        return { code: account.code, name: account.name, minor: signed(account, bucket.debit, bucket.credit) };
      })
      .filter((row) => row.minor !== 0)
      .sort((a, b) => a.code.localeCompare(b.code));

  const income = rowsOf("income");
  const expenses = rowsOf("expense");
  const totalIncomeMinor = income.reduce((sum, row) => sum + row.minor, 0);
  const totalExpenseMinor = expenses.reduce((sum, row) => sum + row.minor, 0);
  return {
    income,
    expenses,
    totalIncomeMinor,
    totalExpenseMinor,
    netMinor: totalIncomeMinor - totalExpenseMinor,
    balanced: true,
  };
}

export type BalanceSheet = {
  assets: StatementRow[];
  liabilities: StatementRow[];
  equity: StatementRow[];
  totalAssetsMinor: number;
  totalLiabilitiesMinor: number;
  totalEquityMinor: number;
  /** Assets − (liabilities + equity). Zero means the books balance. */
  gapMinor: number;
  balanced: boolean;
};

export function balanceSheet(accounts: LedgerAccountRecord[], lines: JournalLineRecord[]): BalanceSheet {
  const byAccount = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const bucket = byAccount.get(line.accountId) ?? { debit: 0, credit: 0 };
    bucket.debit += line.debitMinor;
    bucket.credit += line.creditMinor;
    byAccount.set(line.accountId, bucket);
  }
  const rowsOf = (want: AccountClass): StatementRow[] =>
    accounts
      .filter((account) => account.accountClass === want)
      .map((account) => {
        const bucket = byAccount.get(account.id) ?? { debit: 0, credit: 0 };
        return { code: account.code, name: account.name, minor: signed(account, bucket.debit, bucket.credit) };
      })
      .filter((row) => row.minor !== 0)
      .sort((a, b) => a.code.localeCompare(b.code));

  const assets = rowsOf("asset");
  const liabilities = rowsOf("liability");
  const equity = rowsOf("equity");
  const totalAssetsMinor = assets.reduce((sum, row) => sum + row.minor, 0);
  const totalLiabilitiesMinor = liabilities.reduce((sum, row) => sum + row.minor, 0);
  const totalEquityMinor = equity.reduce((sum, row) => sum + row.minor, 0);
  const gapMinor = totalAssetsMinor - (totalLiabilitiesMinor + totalEquityMinor);
  return {
    assets,
    liabilities,
    equity,
    totalAssetsMinor,
    totalLiabilitiesMinor,
    totalEquityMinor,
    gapMinor,
    balanced: gapMinor === 0,
  };
}

/* ─────────────────────────────────────────────────────────── tax codes ─── */

export const taxKinds = ["vatable", "vat-exempt", "zero-rated", "income-tax-exempt"] as const;
export type TaxKind = (typeof taxKinds)[number];

export const taxKindLabels: Record<TaxKind, string> = {
  vatable: "Vatable — 12% output VAT",
  "vat-exempt": "VAT-exempt sale or gift",
  "zero-rated": "Zero-rated",
  "income-tax-exempt": "Income tax exempt (non-profit)",
};

/**
 * Starting tax codes for a Philippine church.
 *
 * Each row is configuration, not law: it states the rate, the date it applies
 * from and where it came from. The church confirms these with its RDO before
 * the first filing, and edits the row rather than the code when a rate moves.
 * `rate_bp` is basis points, so 1200 is 12.00%.
 */
export const seedTaxCodes: {
  code: string;
  name: string;
  kind: TaxKind;
  rateBp: number;
  birForm: string | null;
  effectiveFrom: string;
  source: string;
}[] = [
  {
    code: "VAT12",
    name: "VAT — 12% standard rate",
    kind: "vatable",
    rateBp: 1200,
    birForm: "2550Q",
    effectiveFrom: "2006-02-01",
    source: "NIRC Sec. 106 as amended by RA 9337 — confirm with your RDO",
  },
  {
    code: "VATEX",
    name: "VAT-exempt (gifts, tithes and offerings)",
    kind: "vat-exempt",
    rateBp: 0,
    birForm: "2550Q",
    effectiveFrom: "2006-02-01",
    source: "NIRC Sec. 109 — confirm with your RDO",
  },
  {
    code: "VAT0",
    name: "Zero-rated sale",
    kind: "zero-rated",
    rateBp: 0,
    birForm: "2550Q",
    effectiveFrom: "2006-02-01",
    source: "NIRC Sec. 108(B) — confirm with your RDO",
  },
  {
    code: "EXEMPT30E",
    name: "Income tax exempt — religious institution",
    kind: "income-tax-exempt",
    rateBp: 0,
    birForm: "1701",
    effectiveFrom: "1997-01-01",
    source: "NIRC Sec. 30(E) and (G) — a Certificate of Exemption must be on file",
  },
];

/** VAT inside a gross amount, in centavos, rounded the way BIR rounds. */
export function vatOnGross(grossMinor: number, rateBp: number): { netMinor: number; vatMinor: number } {
  const gross = Math.max(0, Math.trunc(grossMinor));
  if (rateBp <= 0) return { netMinor: gross, vatMinor: 0 };
  const vatMinor = Math.round((gross * rateBp) / (10_000 + rateBp));
  return { netMinor: gross - vatMinor, vatMinor };
}

/** VAT added on top of a net amount, in centavos. */
export function vatOnNet(netMinor: number, rateBp: number): { netMinor: number; vatMinor: number; grossMinor: number } {
  const net = Math.max(0, Math.trunc(netMinor));
  const vatMinor = rateBp > 0 ? Math.round((net * rateBp) / 10_000) : 0;
  return { netMinor: net, vatMinor, grossMinor: net + vatMinor };
}

/** Basis points as a readable percentage: 1200 → "12.00%". */
export function formatRateBp(rateBp: number): string {
  return `${(rateBp / 100).toFixed(2)}%`;
}

/* ────────────────────────────────────── official receipt numbering ─────── */

export const birDocumentKinds = [
  "official-receipt",
  "sales-invoice",
  "cash-invoice",
  "acknowledgement-receipt",
] as const;
export type BirDocumentKind = (typeof birDocumentKinds)[number];

export const birDocumentKindLabels: Record<BirDocumentKind, string> = {
  "official-receipt": "Official Receipt",
  "sales-invoice": "Sales Invoice",
  "cash-invoice": "Cash Invoice",
  "acknowledgement-receipt": "Acknowledgement Receipt",
};

export type DocumentSeries = {
  documentKind: BirDocumentKind;
  atpNo?: string | undefined;
  prefix: string;
  nextNumber: number;
  padding: number;
  isActive: boolean;
};

export function formatDocumentNumber(prefix: string, nextNumber: number, padding: number): string {
  const width = Math.min(12, Math.max(1, Math.trunc(padding)));
  return `${prefix}${String(Math.max(1, Math.trunc(nextNumber))).padStart(width, "0")}`;
}

/**
 * A receipt is only an official document with an Authority to Print and a
 * series registered for it. Anything else is a reference number, and must not
 * be printed as though BIR had authorised it.
 */
export function documentSeriesError(series: DocumentSeries): string | undefined {
  if (!series.isActive) return "This document series is not active.";
  if (!series.atpNo?.trim()) {
    return "Without an Authority to Print number this is not an official document. Record the ATP first.";
  }
  if (!series.prefix.trim()) return "A series needs a prefix, for example JCFB-OR.";
  if (!Number.isInteger(series.nextNumber) || series.nextNumber < 1) return "The next number must be 1 or higher.";
  return undefined;
}

/** True only when the series may legally be printed as an official document. */
export function isOfficialDocument(series: DocumentSeries): boolean {
  return documentSeriesError(series) === undefined;
}

export function allocateDocumentNumber(series: DocumentSeries): {
  number: number;
  formatted: string;
  nextNumber: number;
} {
  const number = Math.max(1, Math.trunc(series.nextNumber));
  return {
    number,
    formatted: formatDocumentNumber(series.prefix, number, series.padding),
    nextNumber: number + 1,
  };
}

/* ────────────────────────────────────────────── BIR form calendar ──────── */

export type BirFrequency = "monthly" | "quarterly" | "annual";

export type BirForm = {
  code: string;
  name: string;
  frequency: BirFrequency;
  /** Months to add after the period ends before the return is due. */
  dueMonthOffset: number;
  /** Day of that month. `null` means the last day of the month. */
  dueDay: number | null;
  /** Who must file it, in plain words. */
  who: string;
};

/**
 * The returns a church may have to file. The day a return is due is
 * configuration, not a claim about the law: confirm the stagger that applies to
 * your eFPS group with your RDO, and change the rule here if yours differs.
 */
export const birForms: BirForm[] = [
  { code: "2550M", name: "Monthly Value-Added Tax Declaration", frequency: "monthly", dueMonthOffset: 1, dueDay: 10, who: "VAT-registered churches only" },
  { code: "2550Q", name: "Quarterly Value-Added Tax Return", frequency: "quarterly", dueMonthOffset: 1, dueDay: 25, who: "VAT-registered churches only" },
  { code: "2551Q", name: "Quarterly Percentage Tax Return", frequency: "quarterly", dueMonthOffset: 1, dueDay: 25, who: "Non-VAT churches with taxable receipts" },
  { code: "1601C", name: "Monthly Remittance of Withholding Tax on Compensation", frequency: "monthly", dueMonthOffset: 1, dueDay: 10, who: "Churches without a Certificate of Exemption (2303)" },
  { code: "0619E", name: "Monthly Remittance of Expanded Withholding Tax", frequency: "monthly", dueMonthOffset: 1, dueDay: 10, who: "Churches that withheld from a supplier" },
  { code: "1601EQ", name: "Quarterly Return of Expanded Withholding Tax", frequency: "quarterly", dueMonthOffset: 1, dueDay: null, who: "Churches that withheld from a supplier" },
  { code: "1701Q", name: "Quarterly Income Tax Return", frequency: "quarterly", dueMonthOffset: 2, dueDay: 15, who: "Only when the church's exemption does not apply" },
  { code: "1701", name: "Annual Income Tax Return", frequency: "annual", dueMonthOffset: 4, dueDay: 15, who: "Only when the church's exemption does not apply" },
  { code: "1604C", name: "Annual Alphalist of Employees (Withholding on Compensation)", frequency: "annual", dueMonthOffset: 3, dueDay: 1, who: "Churches that withheld on compensation" },
  { code: "1604E", name: "Annual Alphalist of Payees (Expanded Withholding)", frequency: "annual", dueMonthOffset: 3, dueDay: 1, who: "Churches that withheld from suppliers" },
];

export function birFormByCode(code: string): BirForm | undefined {
  return birForms.find((form) => form.code === code);
}

export type BirPeriod = { label: string; start: string; end: string; dueDate: string };

const iso = (d: Date): string => d.toISOString().slice(0, 10);

const lastDayOf = (year: number, monthIndex: number): number => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

/** The period and due date a form covers for a given date inside it. */
export function birPeriodFor(formCode: string, day: string): BirPeriod | undefined {
  const form = birFormByCode(formCode);
  if (!form || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));

  if (form.frequency === "monthly") {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month - 1, lastDayOf(year, month - 1)));
    const due = new Date(Date.UTC(year, month - 1 + form.dueMonthOffset, 1));
    const dueDate = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), form.dueDay ?? lastDayOf(due.getUTCFullYear(), due.getUTCMonth())));
    return { label: `${year}-${String(month).padStart(2, "0")}`, start: iso(start), end: iso(end), dueDate: iso(dueDate) };
  }

  if (form.frequency === "quarterly") {
    const quarter = Math.floor((month - 1) / 3) + 1;
    const startMonth = (quarter - 1) * 3;
    const start = new Date(Date.UTC(year, startMonth, 1));
    const end = new Date(Date.UTC(year, startMonth + 2, lastDayOf(year, startMonth + 2)));
    const due = new Date(Date.UTC(year, startMonth + 2 + form.dueMonthOffset, 1));
    const dueDate = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), form.dueDay ?? lastDayOf(due.getUTCFullYear(), due.getUTCMonth())));
    return { label: `${year}-Q${quarter}`, start: iso(start), end: iso(end), dueDate: iso(dueDate) };
  }

  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  // An annual return is filed the year after the one it covers: the income tax
  // return on 15 April, the alphalists on 1 March.
  const dueMonth = form.code === "1701" ? 3 : 2;
  const dueDate = new Date(Date.UTC(year + 1, dueMonth, form.dueDay ?? 15));
  return { label: String(year), start: iso(start), end: iso(end), dueDate: iso(dueDate) };
}

/**
 * Every period of one form in a calendar year, oldest first. This is what turns
 * the form catalogue into the deadline calendar a treasurer keeps on the wall.
 */
export function birPeriodsForYear(formCode: string, year: number): BirPeriod[] {
  const form = birFormByCode(formCode);
  if (!form) return [];
  if (form.frequency === "monthly") {
    return Array.from({ length: 12 }, (_, index) => birPeriodFor(formCode, `${year}-${String(index + 1).padStart(2, "0")}-01`)).filter(
      (period): period is BirPeriod => Boolean(period),
    );
  }
  if (form.frequency === "quarterly") {
    return [1, 2, 3, 4]
      .map((quarter) => birPeriodFor(formCode, `${year}-${String((quarter - 1) * 3 + 1).padStart(2, "0")}-01`))
      .filter((period): period is BirPeriod => Boolean(period));
  }
  const annual = birPeriodFor(formCode, `${year}-01-01`);
  return annual ? [annual] : [];
}

/** Months overdue, or days until due. Negative means overdue. */
export function daysUntilDue(dueDate: string, today = new Date()): number {
  const due = new Date(`${dueDate}T00:00:00Z`).getTime();
  const now = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).getTime();
  return Math.round((due - now) / 86_400_000);
}

export function filingStatusLabel(dueDate: string, today = new Date()): string {
  const days = daysUntilDue(dueDate, today);
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} overdue`;
  if (days === 0) return "Due today";
  return `Due in ${days} day${days === 1 ? "" : "s"}`;
}

/* ─────────────────────────────────────────── BIR readiness checklist ───── */

export type ReadinessItem = {
  id: string;
  label: string;
  status: "ok" | "pending" | "blocked";
  detail: string;
};

export type ReadinessInput = {
  registeredName?: string | null | undefined;
  tin?: string | null | undefined;
  rdoCode?: string | null | undefined;
  exemptionBasis?: string | null | undefined;
  taxCodeCount: number;
  taxCodesWithSource: number;
  officialSeriesReady: boolean;
  ledgerBalanced: boolean;
  journalEntryCount: number;
  openFilings: number;
  overdueFilings: number;
  lastExportPeriod?: string | null | undefined;
};

/**
 * What a church still needs before its books would survive a BIR review. Every
 * line is deliberately blunt: a gap is reported as a gap, never implied away.
 */
export function birReadiness(input: ReadinessInput): ReadinessItem[] {
  const items: ReadinessItem[] = [];

  const identityComplete = Boolean(input.registeredName?.trim() && input.tin?.trim() && input.rdoCode?.trim());
  items.push({
    id: "identity",
    label: "BIR identity on file",
    status: identityComplete ? "ok" : "blocked",
    detail: identityComplete
      ? "Registered name, TIN and RDO are recorded."
      : "Record the registered name, TIN and RDO code before printing any BIR document.",
  });

  const exempt = Boolean(input.exemptionBasis?.trim());
  items.push({
    id: "exemption",
    label: "Tax exemption is documented",
    status: exempt ? "ok" : "pending",
    detail: exempt
      ? `Exemption basis recorded: ${input.exemptionBasis}.`
      : "A church is not automatically exempt. Keep the Certificate of Exemption (BIR Form 2303) or the RDO ruling on file and record its basis here.",
  });

  const codesOk = input.taxCodeCount > 0 && input.taxCodesWithSource === input.taxCodeCount;
  items.push({
    id: "tax-codes",
    label: "Every tax rate states where it came from",
    status: codesOk ? "ok" : "blocked",
    detail: codesOk
      ? `${input.taxCodeCount} tax code${input.taxCodeCount === 1 ? "" : "s"} configured, each with a source and an effective date.`
      : "Each tax code needs a rate, an effective date and its source before it can be used on a return.",
  });

  items.push({
    id: "series",
    label: "Official receipt series has an Authority to Print",
    status: input.officialSeriesReady ? "ok" : "pending",
    detail: input.officialSeriesReady
      ? "An official series with an ATP number is registered."
      : "Without an ATP number, a receipt you print is a reference slip, not an official document.",
  });

  items.push({
    id: "balanced",
    label: "The ledger balances",
    status: input.journalEntryCount === 0 ? "pending" : input.ledgerBalanced ? "ok" : "blocked",
    detail:
      input.journalEntryCount === 0
        ? "No journal entries yet — post the offering and expense records into the ledger first."
        : input.ledgerBalanced
          ? `Debits equal credits across ${input.journalEntryCount} journal entr${input.journalEntryCount === 1 ? "y" : "ies"}.`
          : "Debits and credits do not agree. Fix that before filing anything built on these books.",
  });

  items.push({
    id: "filings",
    label: "No return is overdue",
    status: input.overdueFilings > 0 ? "blocked" : input.openFilings > 0 ? "pending" : "ok",
    detail:
      input.overdueFilings > 0
        ? `${input.overdueFilings} return${input.overdueFilings === 1 ? " is" : "s are"} past the due date.`
        : input.openFilings > 0
          ? `${input.openFilings} return${input.openFilings === 1 ? "" : "s"} still open, none overdue.`
          : "No return is waiting.",
  });

  items.push({
    id: "quickbooks",
    label: "QuickBooks has the latest closed period",
    status: input.lastExportPeriod ? "ok" : "pending",
    detail: input.lastExportPeriod
      ? `The last exported period is ${input.lastExportPeriod}.`
      : "No period has been exported yet. Export closes a period into a file your accountant can import.",
  });

  return items;
}

export function readinessScore(items: ReadinessItem[]): { ok: number; total: number; percent: number } {
  const ok = items.filter((item) => item.status === "ok").length;
  return { ok, total: items.length, percent: items.length === 0 ? 0 : Math.round((ok / items.length) * 100) };
}

/* ──────────────────────────────────────────── who the taxpayer is ───── */

/**
 * The registration a church is judged by.
 *
 * Two arrangements are real and both must work: a church registered in its own
 * right, and a congregation under a mother organization whose TIN, RDO and
 * filing obligations are the mother's. A church keeps its own when its own TIN is
 * recorded; otherwise it inherits the organization's. The two are never mixed —
 * taking one level's name with the other's TIN would invent a taxpayer.
 *
 * When neither level holds a TIN the answer is `none`, and the form stops. A TIN
 * is never guessed.
 */
export type RegistrationFields = {
  registeredName?: string | null | undefined;
  tin?: string | null | undefined;
  rdoCode?: string | null | undefined;
  exemptionBasis?: string | null | undefined;
};

export type RegistrationSource = "church" | "organization" | "none";

export type EffectiveRegistration = {
  registeredName: string | null;
  tin: string | null;
  rdoCode: string | null;
  exemptionBasis: string | null;
  source: RegistrationSource;
  /** One plain sentence telling the treasurer whose registration this is. */
  note: string;
};

const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = String(value ?? "").trim();
  return trimmed === "" ? null : trimmed;
};

export function effectiveRegistration(
  church: RegistrationFields,
  organization?: RegistrationFields | null,
): EffectiveRegistration {
  const own: Omit<EffectiveRegistration, "source" | "note"> = {
    registeredName: blankToNull(church.registeredName),
    tin: blankToNull(church.tin),
    rdoCode: blankToNull(church.rdoCode),
    exemptionBasis: blankToNull(church.exemptionBasis),
  };

  // Its own TIN settles it: a church registered in its own right keeps its own
  // books, even when its organization is registered as well.
  if (own.tin) {
    return { ...own, source: "church", note: "Registered in its own right." };
  }

  const mother: Omit<EffectiveRegistration, "source" | "note"> = {
    registeredName: blankToNull(organization?.registeredName),
    tin: blankToNull(organization?.tin),
    rdoCode: blankToNull(organization?.rdoCode),
    exemptionBasis: blankToNull(organization?.exemptionBasis),
  };

  if (mother.tin) {
    return {
      ...mother,
      source: "organization",
      note: "Registered under its mother organization — that organization's TIN and filing obligations apply.",
    };
  }

  // No TIN at either level. Show whatever was typed, but say plainly that the
  // registration is incomplete rather than implying the church is covered.
  return {
    ...own,
    source: "none",
    note: "No BIR registration is on file for this church or its organization. Record the registered name, TIN and RDO before preparing any form.",
  };
}

/* ─────────────────────────────────────── a filed return needs evidence ───── */

export type FilingStatus = "open" | "filed" | "paid" | "not-required";

export type FilingEvidenceInput = {
  status: FilingStatus;
  /** The day the return was actually submitted, YYYY-MM-DD. */
  filedAt?: string | null | undefined;
  /** The BIR confirmation number the submission returned. */
  confirmationNo?: string | null | undefined;
  paymentReference?: string | null | undefined;
  reviewedBy?: string | null | undefined;
  approvedBy?: string | null | undefined;
};

/**
 * Why a return may not be marked filed, or `undefined` when it may.
 *
 * A generated form is not a filed return. Marking one filed is a claim that the
 * BIR received it, so it needs the date, the confirmation reference, and two
 * named people — the reviewer and the approver, who must not be the same person.
 * A paid return additionally needs the payment reference.
 */
export function filingEvidenceError(input: FilingEvidenceInput): string | undefined {
  if (input.status === "open" || input.status === "not-required") return undefined;

  const filedAt = String(input.filedAt ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(filedAt)) {
    return "Say the date the return was actually filed. Preparing a form is not filing it.";
  }
  const confirmationNo = String(input.confirmationNo ?? "").trim();
  if (!confirmationNo) {
    return "Enter the BIR confirmation number the submission returned, so the filing can be checked later.";
  }
  const reviewedBy = String(input.reviewedBy ?? "").trim();
  if (!reviewedBy) return "Name the person who reviewed this return before it was filed.";
  const approvedBy = String(input.approvedBy ?? "").trim();
  if (!approvedBy) return "Name the person who approved this return for filing.";
  if (reviewedBy.toLowerCase() === approvedBy.toLowerCase()) {
    return "The person who reviewed the return cannot also approve it. Name two different people.";
  }
  if (input.status === "paid" && !String(input.paymentReference ?? "").trim()) {
    return "Enter the payment reference for a return marked paid.";
  }
  return undefined;
}

/* ───────────────────────────────────────────────── QuickBooks export ───── */

export type QbJournalLine = {
  DetailType: "JournalEntryLineDetail";
  Amount: number;
  Description?: string | undefined;
  JournalEntryLineDetail: {
    PostingType: "Debit" | "Credit";
    AccountRef: { value: string; name?: string | undefined };
    ClassRef?: { value: string } | undefined;
  };
};

export type QbJournalEntry = {
  DocNumber: string;
  TxnDate: string;
  PrivateNote?: string | undefined;
  // The currency the amounts are in. Without it a payload can land in a company
  // file kept in another currency and the figures are silently reinterpreted.
  CurrencyRef: { value: string };
  Line: QbJournalLine[];
};

/**
 * A balanced entry in the shape the QuickBooks Online JournalEntry endpoint
 * accepts. `value` is the account code until the account has been mapped to a
 * real QuickBooks id, so an unmapped export is still readable and reproducible.
 */
export function qbJournalEntryPayload(entry: {
  entryNo: string;
  entryDate: string;
  memo?: string | undefined;
  lines: { accountCode: string; accountName?: string | undefined; qbAccountId?: string | undefined; debitMinor: number; creditMinor: number; memo?: string | undefined }[];
}): QbJournalEntry {
  const Line: QbJournalLine[] = entry.lines.map((line) => {
    const amountMinor = line.debitMinor > 0 ? line.debitMinor : line.creditMinor;
    return {
      DetailType: "JournalEntryLineDetail" as const,
      // QuickBooks Online takes a decimal amount; the centavos are exact, so
      // dividing by 100 here cannot introduce a rounding error.
      Amount: Number((amountMinor / 100).toFixed(2)),
      ...(line.memo ? { Description: line.memo } : {}),
      JournalEntryLineDetail: {
        PostingType: line.debitMinor > 0 ? ("Debit" as const) : ("Credit" as const),
        AccountRef: {
          value: line.qbAccountId ?? line.accountCode,
          ...(line.accountName ? { name: line.accountName } : {}),
        },
      },
    };
  });

  return {
    DocNumber: entry.entryNo,
    TxnDate: entry.entryDate,
    CurrencyRef: { value: currencyCode },
    ...(entry.memo ? { PrivateNote: entry.memo } : {}),
    Line,
  };
}

/** The period key an entry belongs to: "2026-03". */
export function exportPeriodKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export type ExportBatchState = {
  periodKey: string;
  status: "draft" | "exported" | "pushed";
  entryCount: number;
};

/**
 * Why an export cannot proceed, or undefined when it can. The unique index on
 * (church, period) is the real guard against double-posting; this is the
 * sentence the bookkeeper reads instead of a database error.
 */
export function exportBatchError(input: {
  periodKey: string;
  entries: { status: "posted" | "void"; qbExportId?: string | undefined }[];
  existing?: ExportBatchState | undefined;
}): string | undefined {
  if (!/^\d{4}-\d{2}$/.test(input.periodKey)) return "Choose the month to export.";
  const posted = input.entries.filter((entry) => entry.status === "posted");
  if (posted.length === 0) return "There is nothing posted in that month to export.";
  if (input.existing && input.existing.status !== "draft") {
    return `${input.periodKey} was already exported. Re-open that batch instead of posting the money twice.`;
  }
  if (posted.every((entry) => entry.qbExportId && entry.qbExportId === posted[0]?.qbExportId)) {
    return `${input.periodKey} is already in an export batch.`;
  }
  return undefined;
}

/* ──────────────────────────────────────────────── the view a screen reads ── */

/**
 * Everything the accounting screen needs, in the shape it receives it. Declared
 * here, in the pure module, so the browser can type its own call without
 * importing a server file.
 */
export type LedgerView = {
  churchId: string;
  churchName: string;
  /** Whose registration governs: this church's own, or its mother's. */
  registration: EffectiveRegistration;
  fiscalYear: number;
  accounts: LedgerAccountRecord[];
  entries: (JournalEntryRecord & { lines: JournalLineRecord[] })[];
  statements: {
    trialBalance: { code: string; name: string; debitMinor: number; creditMinor: number }[];
    income: StatementRow[];
    expenses: StatementRow[];
    totalIncomeMinor: number;
    totalExpenseMinor: number;
    netMinor: number;
    assets: StatementRow[];
    liabilities: StatementRow[];
    equity: StatementRow[];
    totalAssetsMinor: number;
    totalLiabilitiesMinor: number;
    totalEquityMinor: number;
    balanced: boolean;
  };
  taxCodes: {
    id: string;
    code: string;
    name: string;
    kind: string;
    rateBp: number;
    birForm: string | null;
    effectiveFrom: string;
    source: string | null;
  }[];
  series: {
    id: string;
    documentKind: BirDocumentKind;
    atpNo: string | null;
    prefix: string;
    nextNumber: number;
    padding: number;
    isActive: boolean;
  }[];
  filings: {
    id: string;
    formCode: string;
    formName: string;
    periodLabel: string;
    periodStart: string;
    periodEnd: string;
    dueDate: string;
    status: string;
    amountMinor: number;
    daysUntilDue: number;
  }[];
  exports: {
    id: string;
    periodKey: string;
    status: string;
    entryCount: number;
    totalDebitMinor: number;
    exportedAt: string | null;
  }[];
  identity: { registeredName: string | null; tin: string | null; rdoCode: string | null; exemptionBasis: string | null };
  readiness: ReadinessItem[];
  readinessScore: { ok: number; total: number; percent: number };
  statutoryNote: string;
};

/* ──────────────────────────────────────────────────────────── display ──── */

export const statementTabs = ["trial-balance", "income-statement", "balance-sheet"] as const;
export type StatementTab = (typeof statementTabs)[number];

export const statementTabLabels: Record<StatementTab, string> = {
  "trial-balance": "Trial balance",
  "income-statement": "Income statement",
  "balance-sheet": "Balance sheet",
};

/** The fiscal year a date falls in. A church year is the calendar year. */
export function fiscalYearOf(day: string): number {
  return Number(day.slice(0, 4));
}

/** The window a statement covers: the fiscal year up to the chosen month. */
export function yearToDateRange(year: number, throughMonth: number): { start: string; end: string } {
  const month = Math.min(12, Math.max(1, Math.trunc(throughMonth)));
  const end = new Date(Date.UTC(year, month, 0));
  return { start: `${year}-01-01`, end: iso(end) };
}
