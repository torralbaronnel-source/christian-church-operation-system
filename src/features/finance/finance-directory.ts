// Pure types and rules for the Church Finance module.
//
// Same rule as the other *-directory.ts modules: no database, no React — only
// types, constants and small pure functions, so the controls below can be
// checked without a connection. Server work lives in finance.server.ts and the
// client-callable wrappers in finance.functions.ts.
//
// Money is ALWAYS an integer number of centavos (minor units). Never a float.

export const financeSectionIds = [
  "overview",
  "tithes",
  "donations",
  "expenses",
  "transactions",
  "funds",
  "budgets",
  "reports",
  "users",
] as const;
export type FinanceSectionId = (typeof financeSectionIds)[number];

/* ------------------------------------------------------------------ money */

/** "1,250.50" / "₱1250.5" / "" → 125050 centavos. Throws on nonsense input. */
export function parseMoneyToMinor(value: unknown): number {
  const raw = String(value ?? "")
    .replace(/[₱,\s]/g, "")
    .trim();
  if (raw === "") return 0;
  const negative = raw.startsWith("-");
  const body = negative ? raw.slice(1) : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(body)) {
    throw new Error("Enter an amount like 1250.50 (at most two decimals).");
  }
  const [whole = "0", cents = ""] = body.split(".");
  const minor = Number(whole) * 100 + Number(cents.padEnd(2, "0"));
  return negative ? -minor : minor;
}

export function formatMoney(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const pesos = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${sign}₱${pesos.toLocaleString("en-PH")}.${cents}`;
}

export function formatMoneyInput(minor: number): string {
  return (minor / 100).toFixed(2);
}

/* ------------------------------------------------------------- fund rules */

export const fundKinds = ["general", "building", "missions", "benevolence"] as const;
export type FundKind = (typeof fundKinds)[number];

export const fundRestrictions = [
  "unrestricted",
  "temporarily-restricted",
  "designated",
  "discretionary",
] as const;
export type FundRestriction = (typeof fundRestrictions)[number];

export const fundKindLabels: Record<FundKind, string> = {
  general: "General Operating Fund",
  building: "Building & Facility Fund",
  missions: "Missions & Outreach Fund",
  benevolence: "Pastoral Benevolence Fund",
};

export const fundRestrictionOf: Record<FundKind, FundRestriction> = {
  general: "unrestricted",
  building: "temporarily-restricted",
  missions: "designated",
  benevolence: "discretionary",
};

export const accountKinds = ["bank", "petty-cash", "e-wallet"] as const;
export type AccountKind = (typeof accountKinds)[number];

export const accountKindLabels: Record<AccountKind, string> = {
  bank: "Bank account",
  "petty-cash": "Petty cash vault",
  "e-wallet": "Digital wallet",
};

/** The four funds every church starts with (Golden Rule 5). */
export const defaultFunds: { kind: FundKind; name: string }[] = [
  { kind: "general", name: "General Operating Fund" },
  { kind: "building", name: "Building & Facility Fund" },
  { kind: "missions", name: "Missions & Outreach Fund" },
  { kind: "benevolence", name: "Pastoral Benevolence Fund" },
];

/** A restricted fund may never be spent as if it were the general fund. */
export function isRestricted(fund: Pick<FundRecord, "restriction">): boolean {
  return fund.restriction !== "unrestricted";
}

/* ------------------------------------------------------------ offering batches */

export const serviceCategories = [
  "Sunday 1st Service",
  "Sunday 2nd Service",
  "Youth Service",
  "Midweek Service",
  "Special Thanksgiving",
] as const;
export type ServiceCategory = (typeof serviceCategories)[number];

export const batchStatuses = ["draft", "locked"] as const;
export type BatchStatus = (typeof batchStatuses)[number];

/* ── The Sunday cash chain ────────────────────────────────────────────────
 * A batch only counts money. The chain that makes it auditable has four steps,
 * and each one names the person who took responsibility for it:
 *
 *   collected  the head usher collects the sealed bag at the end of service
 *   counted    two named counters open it together and break it into notes
 *   handed     both counters sign the total over to the treasury
 *   deposit    the treasurer banks it and records the deposit reference
 *
 * Nothing here sets a permission: the server decides who may write.
 */

export const cashChainSteps = ["collected", "counted", "handed", "deposit"] as const;
export type CashChainStep = (typeof cashChainSteps)[number];

export const cashChainLabels: Record<CashChainStep, string> = {
  collected: "Bag collected",
  counted: "Counted by two",
  handed: "Handed to treasury",
  deposit: "Banked",
};

/**
 * How far along the chain a batch is, worked out from the record itself rather
 * than from a stored flag — so a row can never claim a step it did not go
 * through.
 */
export function cashChainStep(batch: BatchRecord): CashChainStep | undefined {
  if (batch.depositAt && (batch.depositMinor ?? 0) > 0) return "deposit";
  if (batch.handoverAt) return "handed";
  if (batch.totalMinor > 0 && batch.counter1.trim() && batch.counter2.trim()) return "counted";
  if (batch.bagNo?.trim() || batch.headUsher?.trim()) return "collected";
  return undefined;
}

/** Every step still to do, in order. Empty means the chain is finished. */
export function cashChainOutstanding(batch: BatchRecord): CashChainStep[] {
  const done = cashChainStep(batch);
  if (!done) return [...cashChainSteps];
  const index = cashChainSteps.indexOf(done);
  return cashChainSteps.slice(index + 1);
}

/** A short line for the list: "Handed to treasury · waiting for banked". */
export function cashChainSummary(batch: BatchRecord): string {
  const done = cashChainStep(batch);
  if (!done) return "Not collected yet";
  const next = cashChainOutstanding(batch)[0];
  return next
    ? `${cashChainLabels[done]} · waiting for ${cashChainLabels[next].toLowerCase()}`
    : `${cashChainLabels[done]} · chain complete`;
}

/**
 * A handover needs both counters named, a counted total, and the bag or the
 * head usher on record. Otherwise the treasury would be signing for money
 * nobody can trace back to a bucket.
 */
export function handoverRuleError(batch: BatchRecord, handedBy: string, receivedBy: string): string | undefined {
  if (batch.handoverAt) return "This batch was already handed over.";
  const rule = batchRuleError(batch.counter1, batch.counter2);
  if (rule) return rule;
  if (batch.totalMinor <= 0) return "Count the money before handing it over.";
  if (!batch.bagNo?.trim() && !batch.headUsher?.trim()) {
    return "Record the sealed bag number or the head usher first, so the money can be traced.";
  }
  if (!handedBy.trim()) return "Name the counter handing the money over.";
  if (!receivedBy.trim()) return "Name the treasury officer receiving the money.";
  if (handedBy.trim().toLowerCase() === receivedBy.trim().toLowerCase()) {
    return "Two different people take part in a handover — one giver and one receiver.";
  }
  return undefined;
}

/**
 * A deposit cannot be recorded before the handover, and the banked amount can
 * never be more than what was counted.
 */
export function depositRuleError(
  batch: BatchRecord,
  depositMinor: number,
  reference: string,
): string | undefined {
  if (!batch.handoverAt) return "Hand the money over to the treasury before recording a deposit.";
  if (batch.depositAt) return "This batch already has a deposit recorded.";
  if (!Number.isInteger(depositMinor) || depositMinor <= 0) return "Enter the amount that reached the bank.";
  if (depositMinor > batch.totalMinor) return "The deposit cannot be more than the amount counted.";
  if (!reference.trim()) return "Enter the deposit slip or transaction reference.";
  return undefined;
}

/** What is still unbanked on a batch, in minor units. */
export function unbankedMinor(batch: BatchRecord): number {
  if (batch.depositAt) return Math.max(0, batch.totalMinor - (batch.depositMinor ?? 0));
  return batch.totalMinor;
}

/** Common Philippine cash denominations, largest first. */
export const cashDenominations = [1000, 500, 200, 100, 50, 20] as const;

export type DenominationCount = { value: number; count: number };

/** Total of the denomination breakdown, in centavos. */
export function denominationsTotal(lines: DenominationCount[]): number {
  return lines.reduce((sum, line) => sum + Math.max(0, line.value) * 100 * Math.max(0, line.count), 0);
}

/**
 * Golden Rule 1 — dual custody. A batch cannot be submitted or locked without
 * two counters, and they must be two different people.
 */
export function batchRuleError(counter1: string, counter2: string): string | undefined {
  const a = counter1.trim();
  const b = counter2.trim();
  if (!a || !b) return "Two counters are required before a batch can be saved or locked.";
  if (a.toLowerCase() === b.toLowerCase()) {
    return "The two counters must be different people.";
  }
  return undefined;
}

/* ---------------------------------------------------------------- donations */

export const donationCampaigns = [
  "Building Fund",
  "Missions Support",
  "Calamity Relief",
  "Anniversary Love Gift",
  "General Giving",
  "Pledges",
] as const;
export type DonationCampaign = (typeof donationCampaigns)[number];

export const paymentMethods = ["cash", "bank-transfer", "check", "gcash", "maya", "in-kind"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "Cash",
  "bank-transfer": "Bank transfer",
  check: "Check",
  gcash: "GCash",
  maya: "Maya",
  "in-kind": "In-kind",
};

/** A check, transfer or e-wallet payment needs a reference number. */
export function needsReference(method: PaymentMethod): boolean {
  return method !== "cash" && method !== "in-kind";
}

/* ---------------------------------------------------------------- expenses */

export const expenseCategories = [
  "Worship Equipment",
  "Electricity & Utilities",
  "Honorarium",
  "Rent & Facilities",
  "Transportation",
  "Office Supplies",
  "Outreach & Missions",
  "Repairs & Maintenance",
  "Other",
] as const;
export type ExpenseCategory = (typeof expenseCategories)[number];

export const disbursementMethods = ["check", "petty-cash", "bank-transfer"] as const;
export type DisbursementMethod = (typeof disbursementMethods)[number];

export const expenseStatuses = ["requested", "approved", "rejected", "paid", "void"] as const;
export type ExpenseStatus = (typeof expenseStatuses)[number];

export const expenseStatusLabels: Record<ExpenseStatus, string> = {
  requested: "Requested",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid / disbursed",
  void: "Voided",
};

/** Requests at or above this amount need a second approver (dual approval). */
export const DUAL_APPROVAL_THRESHOLD_MINOR = 2_000_000; // ₱20,000.00

export function requiresDualApproval(amountMinor: number): boolean {
  return amountMinor >= DUAL_APPROVAL_THRESHOLD_MINOR;
}

/**
 * Golden Rule 2 — segregation of duties. The requester may never approve their
 * own request, and a voided or paid request can no longer change hands.
 */
export function approvalError(input: {
  requester: string;
  approver: string;
  status: ExpenseStatus;
}): string | undefined {
  if (input.status !== "requested") return "Only a request that is awaiting approval can be approved.";
  const requester = input.requester.trim().toLowerCase();
  const approver = input.approver.trim().toLowerCase();
  if (!approver) return "Name the person approving this request.";
  if (requester === approver) return "The requester cannot approve their own expense request.";
  return undefined;
}

/** Golden Rule 3 — no hard delete. Only these statuses may be voided. */
export function voidError(status: ExpenseStatus, reason: string): string | undefined {
  if (status === "void") return "This expense is already voided.";
  if (!reason.trim() || reason.trim().length < 5) {
    return "A void needs a reason of at least 5 characters.";
  }
  return undefined;
}

/* ------------------------------------------------------------------ budgets */

export const budgetStatuses = ["healthy", "near-limit", "over-budget"] as const;
export type BudgetStatus = (typeof budgetStatuses)[number];

/** 0–75% green, 75–90% amber, 90%+ red. */
export function budgetStatus(approvedMinor: number, spentMinor: number): BudgetStatus {
  if (approvedMinor <= 0) return spentMinor > 0 ? "over-budget" : "healthy";
  const ratio = spentMinor / approvedMinor;
  if (ratio >= 0.9) return "over-budget";
  if (ratio >= 0.75) return "near-limit";
  return "healthy";
}

export function budgetPercent(approvedMinor: number, spentMinor: number): number {
  if (approvedMinor <= 0) return 0;
  return Math.min(100, Math.round((spentMinor / approvedMinor) * 100));
}

/* ------------------------------------------------------ responsibilities */

export const financeDuties = ["count", "record", "approve", "disburse", "reconcile"] as const;
export type FinanceDuty = (typeof financeDuties)[number];

export const financeRoles = [
  { slug: "offering-counter", label: "Offering Counter / Deacon" },
  { slug: "bookkeeper", label: "Bookkeeper / Encoder" },
  { slug: "finance-approver", label: "Finance Committee / Approver" },
  { slug: "treasurer", label: "Treasurer / Disbursing Officer" },
  { slug: "internal-auditor", label: "Internal Auditor" },
] as const;
export type FinanceRoleSlug = (typeof financeRoles)[number]["slug"];

export type FinancePermissions = Record<FinanceDuty, boolean>;
export type FinancePermissionsMap = Partial<Record<FinanceRoleSlug, FinancePermissions>>;

export const defaultFinancePermissions: Record<FinanceRoleSlug, FinancePermissions> = {
  "offering-counter": { count: true, record: true, approve: false, disburse: false, reconcile: false },
  bookkeeper: { count: false, record: true, approve: false, disburse: false, reconcile: false },
  "finance-approver": { count: false, record: false, approve: true, disburse: false, reconcile: false },
  treasurer: { count: false, record: true, approve: false, disburse: true, reconcile: true },
  "internal-auditor": { count: false, record: false, approve: false, disburse: false, reconcile: true },
};

export function financeRoleLabel(slug: string): string {
  return financeRoles.find((role) => role.slug === slug)?.label ?? slug;
}

export function parsePermissions(json: string | null | undefined): FinancePermissions {
  const base: FinancePermissions = { count: false, record: false, approve: false, disburse: false, reconcile: false };
  if (!json) return base;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return base;
    const source = parsed as Record<string, unknown>;
    for (const duty of financeDuties) base[duty] = source[duty] === true;
  } catch {
    return base;
  }
  return base;
}

/* ------------------------------------------------------------- records/UI */

export type FundRecord = { id: string; name: string; kind: FundKind; restriction: FundRestriction };

export type AccountRecord = {
  id: string;
  name: string;
  kind: AccountKind;
  fundId?: string | undefined;
  openingMinor: number;
  balanceMinor: number;
};

export type BatchRecord = {
  id: string;
  serviceDate: string;
  serviceCategory: string;
  counter1: string;
  counter2: string;
  cashMinor: number;
  onlineMinor: number;
  checksMinor: number;
  totalMinor: number;
  status: BatchStatus;
  lockedAt?: string | undefined;
  notes?: string | undefined;
  // The sealed-bag chain, filled in as the money travels from the bucket to
  // the bank. Every field is optional because the chain grows one step at a time.
  bagNo?: string | undefined;
  headUsher?: string | undefined;
  handoverAt?: string | undefined;
  depositRef?: string | undefined;
  depositAt?: string | undefined;
  depositMinor?: number | undefined;
};

export type DonationRecord = {
  id: string;
  campaign: string;
  donorName?: string | undefined;
  anonymous: boolean;
  method: PaymentMethod;
  reference?: string | undefined;
  amountMinor: number;
  receivedAt: string;
  fundId?: string | undefined;
  notes?: string | undefined;
};

export type ExpenseRecord = {
  id: string;
  payee: string;
  purpose: string;
  category: string;
  amountMinor: number;
  requestedBy: string;
  approvedBy?: string | undefined;
  secondApprover?: string | undefined;
  rejectedReason?: string | undefined;
  status: ExpenseStatus;
  method?: DisbursementMethod | undefined;
  checkNo?: string | undefined;
  paidAt?: string | undefined;
  fundId?: string | undefined;
  attachmentUrl?: string | undefined;
  createdAt?: string | undefined;
};

export type TransactionRecord = {
  id: string;
  kind: "inflow" | "outflow" | "transfer";
  reference: string;
  memo?: string | undefined;
  amountMinor: number;
  occurredAt: string;
  status: "posted" | "void";
  sourceType?: string | undefined;
  fundId?: string | undefined;
  accountId?: string | undefined;
  voidReason?: string | undefined;
  reversalOf?: string | undefined;
};

export type BudgetRecord = {
  id: string;
  department: string;
  period: string;
  approvedMinor: number;
  spentMinor: number;
};

export type AssignmentRecord = {
  id: string;
  fullName: string;
  email?: string | undefined;
  roleSlug: string;
  status: "active" | "revoked";
  permissions: FinancePermissions;
};

export type FinanceSnapshot = {
  churchId: string | null;
  churchName: string;
  funds: FundRecord[];
  accounts: AccountRecord[];
  batches: BatchRecord[];
  donations: DonationRecord[];
  expenses: ExpenseRecord[];
  transactions: TransactionRecord[];
  budgets: BudgetRecord[];
  assignments: AssignmentRecord[];
};

/**
 * Money actually sitting in one fund: its accounts' opening balances plus every
 * posted movement tagged to that fund. A reversal carries the same fundId, so
 * a voided expense cancels itself out here without deleting anything.
 */
export function fundBalance(snapshot: FinanceSnapshot, fundId: string): number {
  const opening = snapshot.accounts
    .filter((account) => account.fundId === fundId)
    .reduce((sum, account) => sum + account.openingMinor, 0);
  const moved = snapshot.transactions
    .filter((txn) => txn.status === "posted" && txn.fundId === fundId)
    .reduce((sum, txn) => sum + (txn.kind === "outflow" ? -txn.amountMinor : txn.amountMinor), 0);
  return opening + moved;
}

/**
 * Ledger totals for the reports. Reversals are kept apart from fresh income so
 * a voided expense never reads as new giving.
 */
export function ledgerTotals(snapshot: FinanceSnapshot) {
  const posted = snapshot.transactions.filter((t) => t.status === "posted");
  const inflow = posted
    .filter((t) => t.kind === "inflow" && t.sourceType !== "adjustment")
    .reduce((sum, t) => sum + t.amountMinor, 0);
  const outflow = posted
    .filter((t) => t.kind === "outflow" && t.sourceType !== "adjustment")
    .reduce((sum, t) => sum + t.amountMinor, 0);
  const reversals = posted
    .filter((t) => t.sourceType === "adjustment")
    .reduce((sum, t) => sum + (t.kind === "outflow" ? -t.amountMinor : t.amountMinor), 0);
  return { inflow, outflow, reversals, net: inflow - outflow + reversals };
}

export const emptySnapshot: FinanceSnapshot = {
  churchId: null,
  churchName: "Your Church",
  funds: [],
  accounts: [],
  batches: [],
  donations: [],
  expenses: [],
  transactions: [],
  budgets: [],
  assignments: [],
};

/* --------------------------------------------------------------- summaries */

export type FinanceSummary = {
  incomeMonthMinor: number;
  expenseMonthMinor: number;
  balanceMinor: number;
  pendingApprovals: number;
  uncountedBatches: number;
  fundBreakdown: { name: string; minor: number }[];
  trend: { month: string; incomeMinor: number; expenseMinor: number }[];
};

function monthKey(value: string): string {
  return value.slice(0, 7);
}

/** The month before `date`, as YYYY-MM, worked out in local time. */
function previousMonthKey(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth() - 1, 15);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** This month as YYYY-MM, in local time so the trend labels match the calendar. */
export function currentMonthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * The overview numbers, derived from the ledger — never typed in by hand.
 * `today` is passed in so the result is deterministic and testable.
 */
export function summarize(snapshot: FinanceSnapshot, today = new Date()): FinanceSummary {
  const thisMonth = currentMonthKey(today);
  const prev = previousMonthKey(today);

  // Reversals net out inside the summaries; only real giving and spending count.
  const posted = snapshot.transactions.filter((t) => t.status === "posted" && t.sourceType !== "adjustment");
  const incomeMonthMinor = posted
    .filter((t) => t.kind === "inflow" && monthKey(t.occurredAt) === thisMonth)
    .reduce((sum, t) => sum + t.amountMinor, 0);
  const expenseMonthMinor = posted
    .filter((t) => t.kind === "outflow" && monthKey(t.occurredAt) === thisMonth)
    .reduce((sum, t) => sum + t.amountMinor, 0);

  // Fund balances come from the ledger, so money given to a restricted fund
  // shows up there even before a bank account has been added.
  const fundBreakdown = snapshot.funds.map((fund) => ({
    name: fund.name,
    minor: fundBalance(snapshot, fund.id),
  }));
  const balanceMinor = fundBreakdown.reduce((sum, fund) => sum + fund.minor, 0);

  const months = [prev, thisMonth];
  const trend = months.map((month) => ({
    month,
    incomeMinor: posted
      .filter((t) => t.kind === "inflow" && monthKey(t.occurredAt) === month)
      .reduce((sum, t) => sum + t.amountMinor, 0),
    expenseMinor: posted
      .filter((t) => t.kind === "outflow" && monthKey(t.occurredAt) === month)
      .reduce((sum, t) => sum + t.amountMinor, 0),
  }));

  return {
    incomeMonthMinor,
    expenseMonthMinor,
    balanceMinor,
    pendingApprovals: snapshot.expenses.filter((e) => e.status === "requested").length,
    uncountedBatches: snapshot.batches.filter((b) => b.status === "draft").length,
    fundBreakdown,
    trend,
  };
}

/* ----------------------------------------------------------------- filters */

export const expenseFilters = ["all", ...expenseStatuses] as const;
export type ExpenseFilter = (typeof expenseFilters)[number];

export function filterExpenses<T extends ExpenseRecord>(rows: T[], query: string, status: ExpenseFilter): T[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (status !== "all" && row.status !== status) return false;
    if (!needle) return true;
    return `${row.payee} ${row.purpose} ${row.category} ${row.requestedBy} ${row.id}`
      .toLowerCase()
      .includes(needle);
  });
}

export function filterTransactions<T extends TransactionRecord>(
  rows: T[],
  query: string,
  kind: "all" | "inflow" | "outflow" | "transfer",
): T[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (kind !== "all" && row.kind !== kind) return false;
    if (!needle) return true;
    return `${row.reference} ${row.memo ?? ""} ${row.sourceType ?? ""} ${row.id}`.toLowerCase().includes(needle);
  });
}

export const financePeriods: string[] = (() => {
  const now = new Date();
  const years: string[] = [];
  for (let i = 0; i < 3; i += 1) years.push(String(now.getFullYear() - i));
  return years;
})();
