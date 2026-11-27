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

/**
 * The one currency these books are kept in. Nothing in this app converts money:
 * a peso is a peso, and the QuickBooks export declares the same code so a
 * downloaded payload cannot land in a dollar company file.
 */
export const currencyCode = "PHP" as const;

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

/* ------------------------------------------------------------ member giving */

// Envelope giving: one row per giver per gift. The money is already in the
// ledger as an offering batch total; this row says who it came from, which is
// what an annual giving statement is built from.
export const givingTypes = [
  "tithe",
  "offering",
  "building",
  "missions",
  "thanksgiving",
  "special",
] as const;
export type GivingType = (typeof givingTypes)[number];

export const givingTypeLabels: Record<GivingType, string> = {
  tithe: "Tithe",
  offering: "Offering",
  building: "Building fund",
  missions: "Missions",
  thanksgiving: "Thanksgiving",
  special: "Special gift",
};

export type GivingRecord = {
  id: string;
  memberId?: string | undefined;
  personId?: string | undefined;
  memberName?: string | undefined;
  batchId?: string | undefined;
  envelopeNo?: string | undefined;
  givingType: GivingType;
  amountMinor: number;
  method: PaymentMethod;
  referenceNo?: string | undefined;
  receivedAt: string;
  isConfidential: boolean;
  notes?: string | undefined;
  createdAt?: string | undefined;
};

/** A member the giving form can credit: enough to tell two people apart. */
export type GivingMemberOption = {
  id: string;
  label: string;
  email?: string | undefined;
};

/** The year a gift belongs to, from its `received_at` date. */
export function givingYear(record: GivingRecord): number {
  return Number(record.receivedAt.slice(0, 4));
}

/**
 * One member's year of giving, the way a printed statement reads it: a total,
 * the split by kind of gift, and the split by month. Confidential gifts are
 * counted in the total but never itemised, so a pastoral gift does not appear
 * line by line on a slip someone else may see.
 */
export function annualGivingStatement(records: GivingRecord[], year: number) {
  const yearRecords = records.filter((record) => givingYear(record) === year);
  const disclosed = yearRecords.filter((record) => !record.isConfidential);
  const totalMinor = yearRecords.reduce((sum, record) => sum + record.amountMinor, 0);
  const byType = givingTypes
    .map((type) => ({
      type,
      label: givingTypeLabels[type],
      minor: yearRecords.filter((r) => r.givingType === type).reduce((sum, r) => sum + r.amountMinor, 0),
    }))
    .filter((row) => row.minor > 0);
  const byMonth = Array.from({ length: 12 }, (_, index) => {
    const month = String(index + 1).padStart(2, "0");
    return {
      month,
      minor: yearRecords
        .filter((r) => r.receivedAt.slice(5, 7) === month)
        .reduce((sum, r) => sum + r.amountMinor, 0),
    };
  });
  return {
    year,
    totalMinor,
    giftCount: yearRecords.length,
    confidentialCount: yearRecords.length - disclosed.length,
    byType,
    byMonth,
    entries: disclosed,
  };
}

export type GivingStatement = ReturnType<typeof annualGivingStatement>;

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

/**
 * What a new expense request means for its ministry budget line.
 *
 *   ok              — comfortably inside the approved amount
 *   warning         — 75% or more used, shown but not blocking
 *   second-approval — 90% or more used, needs a second signer before payment
 *   blocked         — the request would go over the approved amount
 */
export type BudgetReview = {
  kind: "ok" | "warning" | "second-approval" | "blocked";
  percent: number;
  message?: string;
};

export function budgetReview(input: {
  approvedMinor: number;
  spentMinor: number;
  incomingMinor: number;
  department: string;
}): BudgetReview {
  const { approvedMinor, spentMinor, incomingMinor, department } = input;
  if (approvedMinor <= 0) return { kind: "ok", percent: 0 };
  const projectedMinor = spentMinor + incomingMinor;
  const ratio = projectedMinor / approvedMinor;
  const percent = Math.round(ratio * 100);
  if (ratio > 1) {
    return {
      kind: "blocked",
      percent,
      message: `${department} would reach ${percent}% of its approved budget — pass a budget supplement before requesting this expense.`,
    };
  }
  if (ratio >= 0.9) {
    return {
      kind: "second-approval",
      percent,
      message: `${department} would reach ${percent}% of its budget, so this expense needs a second approval before it is paid.`,
    };
  }
  if (ratio >= 0.75) {
    return {
      kind: "warning",
      percent,
      message: `${department} would reach ${percent}% of its budget. Watch this line.`,
    };
  }
  return { kind: "ok", percent };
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
  // The account holding the money: the cash box the bag went to, and the bank
  // account the treasurer later banked it into.
  targetAccountId?: string | undefined;
  depositAccountId?: string | undefined;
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
  ministryId?: string | undefined;
  budgetId?: string | undefined;
  disbursedFromAccountId?: string | undefined;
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
  ministryId?: string | undefined;
  department: string;
  period: string;
  fiscalYear: number;
  approvedMinor: number;
  spentMinor: number;
  allocatedFundId?: string | undefined;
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
  giving: GivingRecord[];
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
  giving: [],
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

/* ------------------------------------------------------------ date periods */

// The cockpit asks one question before anything else: "which stretch of time am
// I looking at?" These are the four presets a treasurer actually uses.
export const cockpitPeriods = ["month", "last-month", "quarter", "year"] as const;
export type CockpitPeriod = (typeof cockpitPeriods)[number];

export const financePeriodLabels: Record<CockpitPeriod, string> = {
  month: "This month",
  "last-month": "Last month",
  quarter: "This quarter",
  year: "Year to date",
};

function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export type PeriodRange = { period: CockpitPeriod; start: string; end: string; label: string };

/**
 * The first and last day of a preset, worked out in local time so the range
 * matches the dates people typed on the vouchers. Both ends are inclusive.
 */
export function periodRange(period: CockpitPeriod, today = new Date()): PeriodRange {
  const year = today.getFullYear();
  const month = today.getMonth();
  let start: Date;
  let end: Date = today;
  if (period === "month") {
    start = new Date(year, month, 1);
  } else if (period === "last-month") {
    start = new Date(year, month - 1, 1);
    end = new Date(year, month, 0);
  } else if (period === "quarter") {
    start = new Date(year, Math.floor(month / 3) * 3, 1);
  } else {
    start = new Date(year, 0, 1);
  }
  return { period, start: isoDay(start), end: isoDay(end), label: financePeriodLabels[period] };
}

/** True when a YYYY-MM-DD date sits inside the range, both ends included. */
export function inPeriod(day: string, range: PeriodRange): boolean {
  const key = day.slice(0, 10);
  return key >= range.start && key <= range.end;
}

// ---------------------------------------------------------------------------
// Date range for a list
// ---------------------------------------------------------------------------
//
// The cockpit picks one stretch of time for the whole screen; a list needs the
// other shape — "show me March", or "show me the 3rd to the 14th, because that
// is the period the auditor asked about". Both ends are inclusive and compared
// as YYYY-MM-DD strings, which is exact for an ISO date and needs no Date
// object, so a row can never drift a day across a timezone.
//
// The four month presets are resolved by periodRange above on purpose: one
// definition of "this month" in the codebase means the figures on the cockpit
// and the rows in the list can never disagree about which month it is.

export const tableDatePresets = ["all", "month", "last-month", "quarter", "year", "custom"] as const;
export type TableDatePreset = (typeof tableDatePresets)[number];

export const tableDateLabels: Record<TableDatePreset, string> = {
  all: "All dates",
  month: "This month",
  "last-month": "Last month",
  quarter: "This quarter",
  year: "Year to date",
  custom: "Custom range",
};

/** What the reader picked. `from`/`to` are read only for the custom preset. */
export type TableDateRange = {
  preset: TableDatePreset;
  from?: string | undefined;
  to?: string | undefined;
};

/** The default: no date filter at all, which is what a list opens on. */
export const allTableDates: TableDateRange = { preset: "all" };

/** A range after resolution. A null end means that side is unbounded. */
export type ResolvedTableDateRange = { start: string | null; end: string | null; label: string };

const monthShort = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * `2026-03-04` read back as `4 Mar 2026`. Returns the input when it is not a
 * plain date, so a malformed value is shown rather than hidden.
 */
export function dayLabel(day: string): string {
  const key = day.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return day;
  const [, year, month, date] = match;
  const name = monthShort[Number(month) - 1];
  if (!name) return day;
  return `${Number(date)} ${name} ${year}`;
}

/** A date input's value, or undefined when it is blank or not a plain date. */
function normaliseDay(value: string | undefined): string | undefined {
  const key = value?.slice(0, 10) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : undefined;
}

/**
 * Turn the reader's choice into the two bounds a list compares against.
 *
 * A custom range with the ends the wrong way round is swapped rather than
 * emptied, and the label reports the bounds actually applied — so what the
 * screen says it is showing is always what it is showing.
 */
export function resolveTableDateRange(
  range: TableDateRange,
  today = new Date(),
): ResolvedTableDateRange {
  if (range.preset === "all") return { start: null, end: null, label: tableDateLabels.all };

  if (range.preset === "custom") {
    const from = normaliseDay(range.from) ?? null;
    const to = normaliseDay(range.to) ?? null;
    // One typed end stays open on the other side: "on or after 1 Jan" must not
    // quietly become a single day.
    const [low, high] = from !== null && to !== null && from > to ? [to, from] : [from, to];
    const label =
      low !== null && high !== null
        ? `${dayLabel(low)} – ${dayLabel(high)}`
        : low !== null
          ? `On or after ${dayLabel(low)}`
          : high !== null
            ? `On or before ${dayLabel(high)}`
            : tableDateLabels.custom;
    return { start: low, end: high, label };
  }

  const built = periodRange(range.preset, today);
  return { start: built.start, end: built.end, label: built.label };
}

/**
 * True when a row's date falls in the range, both ends included.
 *
 * A row with no date is NOT inside a bounded range: it cannot be said to belong
 * to March, and quietly including it would overstate the month's rows. With no
 * range chosen, every row shows, dated or not.
 */
export function withinTableDateRange(
  day: string | undefined,
  range: ResolvedTableDateRange,
): boolean {
  if (range.start === null && range.end === null) return true;
  const key = day?.slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  if (range.start !== null && key < range.start) return false;
  if (range.end !== null && key > range.end) return false;
  return true;
}

/** Everything the overview cockpit needs for the chosen stretch of time. */
export type PeriodSummary = {
  range: PeriodRange;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  movements: number;
  liquidMinor: number;
  activeAccounts: number;
  approvalsWaiting: number;
  depositsWaiting: number;
  fundBreakdown: { name: string; minor: number }[];
  budgets: { approvedMinor: number; spentMinor: number; percent: number; remainingMinor: number };
};

export function summarizePeriod(snapshot: FinanceSnapshot, range: PeriodRange): PeriodSummary {
  // Reversals cancel themselves inside the ledger totals; only real money in
  // and out of the period counts toward the two headline numbers.
  const posted = snapshot.transactions.filter(
    (t) => t.status === "posted" && t.sourceType !== "adjustment" && t.sourceType !== "transfer" && inPeriod(t.occurredAt, range),
  );
  const incomeMinor = posted.filter((t) => t.kind === "inflow").reduce((sum, t) => sum + t.amountMinor, 0);
  const expenseMinor = posted.filter((t) => t.kind === "outflow").reduce((sum, t) => sum + t.amountMinor, 0);

  const budgets = snapshot.budgets.reduce(
    (acc, line) => ({ approved: acc.approved + line.approvedMinor, spent: acc.spent + line.spentMinor }),
    { approved: 0, spent: 0 },
  );
  const percent = budgets.approved > 0 ? Math.round((budgets.spent / budgets.approved) * 100) : 0;

  return {
    range,
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
    movements: posted.length,
    liquidMinor: snapshot.accounts.reduce((sum, account) => sum + account.balanceMinor, 0),
    activeAccounts: snapshot.accounts.length,
    approvalsWaiting: snapshot.expenses.filter((e) => e.status === "requested").length,
    // A locked bag that has not reached a bank account yet is money somebody
    // is still carrying, so it belongs in the to-do list.
    depositsWaiting: snapshot.batches.filter((b) => b.status === "locked").length,
    fundBreakdown: snapshot.funds.map((fund) => ({ name: fund.name, minor: fundBalance(snapshot, fund.id) })),
    budgets: {
      approvedMinor: budgets.approved,
      spentMinor: budgets.spent,
      percent,
      remainingMinor: Math.max(0, budgets.approved - budgets.spent),
    },
  };
}

/**
 * Income and expense for each of the last `count` months, oldest first, so the
 * cockpit can draw a bar chart that reads left to right like a calendar page.
 */
export function monthlyFlow(
  snapshot: FinanceSnapshot,
  count = 6,
  today = new Date(),
): { month: string; incomeMinor: number; expenseMinor: number }[] {
  const posted = snapshot.transactions.filter(
    (t) => t.status === "posted" && t.sourceType !== "adjustment" && t.sourceType !== "transfer",
  );
  const months: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth() - back, 15);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return months.map((month) => ({
    month,
    incomeMinor: posted
      .filter((t) => t.kind === "inflow" && monthKey(t.occurredAt) === month)
      .reduce((sum, t) => sum + t.amountMinor, 0),
    expenseMinor: posted
      .filter((t) => t.kind === "outflow" && monthKey(t.occurredAt) === month)
      .reduce((sum, t) => sum + t.amountMinor, 0),
  }));
}

/**
 * Where the money came from, and where it went, for one period.
 *
 * The ledger already records a source on every posted movement, so the dashboard
 * groups those instead of asking the treasurer to tag anything twice. Shares are
 * rounded to whole percent for the bar widths; the amounts stay exact in cents.
 */
const sourceLabels: Record<string, string> = {
  offering: "Offerings",
  "offering-deposit": "Offerings banked",
  donation: "Donations",
  expense: "Expenses",
  "bank-fee": "Bank charges",
  adjustment: "Adjustments",
  transfer: "Transfers",
};

export function sourceBreakdown(
  snapshot: FinanceSnapshot,
  range: PeriodRange,
  kind: "inflow" | "outflow",
): { key: string; label: string; minor: number; share: number }[] {
  const posted = snapshot.transactions.filter(
    (t) =>
      t.status === "posted" &&
      t.kind === kind &&
      t.sourceType !== "adjustment" &&
      t.sourceType !== "transfer" &&
      inPeriod(t.occurredAt, range),
  );
  const byKey = new Map<string, number>();
  for (const txn of posted) {
    const key = txn.sourceType ?? "other";
    byKey.set(key, (byKey.get(key) ?? 0) + txn.amountMinor);
  }
  const total = [...byKey.values()].reduce((sum, minor) => sum + minor, 0);
  return [...byKey.entries()]
    .map(([key, minor]) => ({
      key,
      label: sourceLabels[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/-/g, " "),
      minor,
      share: total > 0 ? Math.round((minor / total) * 100) : 0,
    }))
    .sort((a, b) => b.minor - a.minor);
}

/* ----------------------------------------------------------------- filters */

/**
 * How one finance row reads on a phone.
 *
 * A six-column money table on a 390 px screen hides what the reader came for:
 * the amount sits off to the right behind a sideways scroll, and the row loses
 * the label that says what it is. So below the `md` breakpoint each row is drawn
 * as a card instead — the label it is known by leads, the first amount sits
 * beside it, and every other column follows as a label/value pair underneath.
 *
 * The lead is the first readable column rather than a named one, so a screen that
 * reorders its columns keeps working without touching this rule. When a table has
 * only amounts to show, the lead is that amount and there is no second copy of it.
 */
export function phoneCardParts<T extends { id: string; numeric?: boolean | undefined }>(
  columns: T[],
): { lead: T | undefined; amount: T | undefined; rest: T[] } {
  const lead = columns.find((column) => !column.numeric) ?? columns[0];
  // A lead that is itself an amount already fills that slot, so asking for the
  // first numeric column would put a second figure on the same line.
  const amount = lead && !lead.numeric ? columns.find((column) => column.numeric) : undefined;
  const rest = columns.filter((column) => column !== lead && column !== amount);
  return { lead, amount, rest };
}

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

// ---------------------------------------------------------------------------
// Who recorded an entry, and what happened to it since
// ---------------------------------------------------------------------------
/**
 * One row of an entry's history, as the drawer shows it.
 *
 * It is read from the audit trail, never stored on the entry itself: the trail
 * is append-only evidence, so a later edit can never rewrite who did what.
 */
export type LedgerHistoryEntry = {
  id: string;
  action: "create" | "update" | "delete";
  actor: string;
  summary: string;
  at: string;
};

/** A step of that history, in the shape the drawer's timeline already draws. */
export type LedgerHistoryStep = { label: string; note: string; at: string; done: boolean };

/** The actor recorded when nobody was signed in - a scheduled job, not a person. */
export const automaticActor = "system";

/**
 * How the drawer names an actor.
 *
 * A job and a person must not read the same: "system" is not somebody a
 * treasurer can go and ask, so it is spelled out as the automatic one.
 */
export function actorLabel(actor: string | null | undefined): string {
  const name = (actor ?? "").trim();
  if (!name || name === automaticActor) return "Recorded automatically by COSS";
  return name;
}

/**
 * Who recorded the entry: the person on its earliest "create" row.
 *
 * Returns `undefined` when the trail holds nothing for the entry, so the screen
 * can say the history is unavailable instead of inventing a name. Rows arrive
 * newest-first from the read, so the oldest one is found by date and not by
 * position.
 */
export function recordedByOf(entries: LedgerHistoryEntry[]): string | undefined {
  const creates = entries
    .filter((entry) => entry.action === "create")
    .sort((a, b) => a.at.localeCompare(b.at));
  const earliest = creates[0];
  if (earliest) return actorLabel(earliest.actor);
  const oldest = [...entries].sort((a, b) => a.at.localeCompare(b.at))[0];
  return oldest ? actorLabel(oldest.actor) : undefined;
}

/**
 * The entry's history, newest first, in plain sentences.
 *
 * The label says what kind of change it was in everyday words - a treasurer
 * reading "Recorded" and "Changed" needs no glossary, and "Removed" is only
 * ever a reversal, because a posted entry is never deleted.
 */
export function ledgerHistorySteps(entries: LedgerHistoryEntry[]): LedgerHistoryStep[] {
  const label: Record<LedgerHistoryEntry["action"], string> = {
    create: "Recorded",
    update: "Changed",
    delete: "Reversed",
  };
  return [...entries]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((entry) => ({
      label: label[entry.action] ?? "Changed",
      note: `${entry.summary} - ${actorLabel(entry.actor)}`,
      at: entry.at,
      done: true,
    }));
}
