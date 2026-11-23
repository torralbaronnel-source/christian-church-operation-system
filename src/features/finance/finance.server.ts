import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches } from "@/lib/schema";
import { chooseChurchMessage, missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import {
  budgets,
  donations,
  expenses,
  financeAccounts,
  financeAssignments,
  financeTransactions,
  funds,
  offeringBatches,
} from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import { authorizeRequest } from "@/api/guards.server";
import {
  approvalError,
  batchRuleError,
  defaultFunds,
  denominationsTotal,
  fundRestrictionOf,
  needsReference,
  parseMoneyToMinor,
  parsePermissions,
  requiresDualApproval,
  voidError,
  cashChainSummary,
  depositRuleError,
  handoverRuleError,
  type AccountKind,
  type BatchRecord,
  type BudgetRecord,
  type DenominationCount,
  type DonationRecord,
  type DisbursementMethod,
  type ExpenseRecord,
  type ExpenseStatus,
  type FinanceSnapshot,
  type FundKind,
  type FundRecord,
  type PaymentMethod,
  type TransactionRecord,
  type AssignmentRecord,
} from "./finance-directory";

// Server-only database work for the Church Finance module.
// Every write also appends a row to the audit trail (best effort — a logging
// failure never loses the saved record). Never import this from a route file.

export type FinanceResult<T> = { ok: true; data: T; warning?: string } | { ok: false; error: string };

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) return { ok: false, error: "That record already exists." };
  if (/Enter an amount|required|must be|only a|already/.test(message)) return { ok: false, error: message };
  return { ok: false, error: fallback };
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The church a request belongs to, resolved by the shared tenant rule: a named
 * church must exist, and every read and write below filters by its id.
 */
async function resolveChurchId(churchId?: string | null): Promise<string | undefined> {
  return (await resolveTenant(churchId)).church?.id ?? undefined;
}

/**
 * Same, but keeps the reason there is no church: a named church that does not
 * exist and a request that named none while several exist are both errors now,
 * not a cue to borrow another tenant's rows.
 */
async function requireChurchId(
  churchId?: string | null,
): Promise<{ id: string } | { error: string }> {
  const { church, notFound, ambiguous } = await resolveTenant(churchId);
  if (notFound) return { error: otherChurchMessage };
  if (ambiguous) return { error: chooseChurchMessage };
  if (!church) return { error: missingChurchMessage };
  return { id: church.id };
}

/**
 * One record's tenant check. A row may only be changed by a request that names
 * (or defaults to) the church the row already belongs to.
 */
async function rowBelongsTo(rowChurchId: string, churchId?: string | null): Promise<boolean> {
  const resolved = await resolveChurchId(churchId ?? rowChurchId);
  return resolved === rowChurchId;
}

async function audit(input: {
  action: "create" | "update" | "delete";
  entity: string;
  entityId: string;
  churchId: string;
  summary: string;
  actor?: string;
  before?: Record<string, string | null>;
  after?: Record<string, string | null>;
}): Promise<string | undefined> {
  try {
    await writeAudit(input);
    return undefined;
  } catch {
    return "Saved, but the audit log entry could not be written.";
  }
}

/** Every seeded fund, created once per church. */
export async function seedDefaultFunds(churchId: string): Promise<FundRecord[]> {
  const db = await getDb();
  const existing = await db.select().from(funds).where(eq(funds.churchId, churchId));
  if (existing.length) return existing.map(toFund);

  const rows = defaultFunds.map((fund, index) => ({
    id: `fnd_${churchId.slice(-6)}_${String(index + 1).padStart(2, "0")}`,
    churchId,
    name: fund.name,
    kind: fund.kind,
    restriction: fundRestrictionOf[fund.kind],
  }));
  await db.insert(funds).values(rows);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind as FundKind,
    restriction: row.restriction as FundRecord["restriction"],
  }));
}

function toFund(row: typeof funds.$inferSelect): FundRecord {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as FundKind,
    restriction: row.restriction as FundRecord["restriction"],
  };
}

function toBatch(row: typeof offeringBatches.$inferSelect): BatchRecord {
  return {
    id: row.id,
    serviceDate: row.serviceDate,
    serviceCategory: row.serviceCategory,
    counter1: row.counter1,
    counter2: row.counter2,
    cashMinor: row.cashMinor,
    onlineMinor: row.onlineMinor,
    checksMinor: row.checksMinor,
    totalMinor: row.totalMinor,
    status: row.status as BatchRecord["status"],
    lockedAt: row.lockedAt ?? undefined,
    notes: row.notes ?? undefined,
    bagNo: row.bagNo ?? undefined,
    headUsher: row.headUsher ?? undefined,
    handoverAt: row.handoverAt ?? undefined,
    depositRef: row.depositRef ?? undefined,
    depositAt: row.depositAt ?? undefined,
    depositMinor: row.depositMinor ?? 0,
  };
}

function toDonation(row: typeof donations.$inferSelect): DonationRecord {
  return {
    id: row.id,
    campaign: row.campaign,
    donorName: row.donorName ?? undefined,
    anonymous: row.anonymous,
    method: row.method as PaymentMethod,
    reference: row.reference ?? undefined,
    amountMinor: row.amountMinor,
    receivedAt: row.receivedAt,
    fundId: row.fundId ?? undefined,
    notes: row.notes ?? undefined,
  };
}

function toExpense(row: typeof expenses.$inferSelect): ExpenseRecord {
  return {
    id: row.id,
    payee: row.payee,
    purpose: row.purpose,
    category: row.category,
    amountMinor: row.amountMinor,
    requestedBy: row.requestedBy,
    approvedBy: row.approvedBy ?? undefined,
    secondApprover: row.secondApprover ?? undefined,
    rejectedReason: row.rejectedReason ?? undefined,
    status: row.status as ExpenseStatus,
    method: (row.method as DisbursementMethod | null) ?? undefined,
    checkNo: row.checkNo ?? undefined,
    paidAt: row.paidAt ?? undefined,
    fundId: row.fundId ?? undefined,
    attachmentUrl: row.attachmentUrl ?? undefined,
    createdAt: row.createdAt,
  };
}

function toTransaction(row: typeof financeTransactions.$inferSelect): TransactionRecord {
  return {
    id: row.id,
    kind: row.kind as TransactionRecord["kind"],
    reference: row.reference,
    memo: row.memo ?? undefined,
    amountMinor: row.amountMinor,
    occurredAt: row.occurredAt,
    status: row.status as TransactionRecord["status"],
    sourceType: row.sourceType ?? undefined,
    fundId: row.fundId ?? undefined,
    accountId: row.accountId ?? undefined,
    voidReason: row.voidReason ?? undefined,
    reversalOf: row.reversalOf ?? undefined,
  };
}

function toBudget(row: typeof budgets.$inferSelect): BudgetRecord {
  return {
    id: row.id,
    department: row.department,
    period: row.period,
    approvedMinor: row.approvedMinor,
    spentMinor: row.spentMinor,
  };
}

function toAssignment(row: typeof financeAssignments.$inferSelect): AssignmentRecord {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email ?? undefined,
    roleSlug: row.roleSlug,
    status: row.status as AssignmentRecord["status"],
    permissions: parsePermissions(row.permissionsJson),
  };
}

/** Everything the finance screens read, for one church. */
export async function loadFinance(churchId?: string | null): Promise<FinanceSnapshot> {
  const resolved = await resolveChurchId(churchId);
  if (!resolved) {
    return {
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
  }

  const [fundRows, accountRows, batchRows, donationRows, expenseRows, txnRows, budgetRows, assignmentRows] =
    await Promise.all([
      seedDefaultFunds(resolved),
      (await getDb()).select().from(financeAccounts).where(eq(financeAccounts.churchId, resolved)).orderBy(asc(financeAccounts.name)),
      (await getDb())
        .select()
        .from(offeringBatches)
        .where(eq(offeringBatches.churchId, resolved))
        .orderBy(desc(offeringBatches.serviceDate)),
      (await getDb()).select().from(donations).where(eq(donations.churchId, resolved)).orderBy(desc(donations.receivedAt)),
      (await getDb()).select().from(expenses).where(eq(expenses.churchId, resolved)).orderBy(desc(expenses.createdAt)),
      (await getDb())
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.churchId, resolved))
        .orderBy(desc(financeTransactions.occurredAt)),
      (await getDb()).select().from(budgets).where(eq(budgets.churchId, resolved)).orderBy(asc(budgets.department)),
      (await getDb())
        .select()
        .from(financeAssignments)
        .where(eq(financeAssignments.churchId, resolved))
        .orderBy(asc(financeAssignments.fullName)),
    ]);

  const [church] = await (await getDb())
    .select({ name: churches.name })
    .from(churches)
    .where(eq(churches.id, resolved))
    .limit(1);

  const posted = txnRows.map(toTransaction);
  const accountBalances = accountRows.map((row) => {
    const moved = posted
      .filter((t) => t.status === "posted" && t.accountId === row.id)
      .reduce((sum, t) => sum + (t.kind === "outflow" ? -t.amountMinor : t.amountMinor), 0);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind as AccountKind,
      fundId: row.fundId ?? undefined,
      openingMinor: row.openingBalance,
      balanceMinor: row.openingBalance + moved,
    };
  });

  return {
    churchId: resolved,
    churchName: church?.name ?? "Your Church",
    funds: fundRows,
    accounts: accountBalances,
    batches: batchRows.map(toBatch),
    donations: donationRows.map(toDonation),
    expenses: expenseRows.map(toExpense),
    transactions: posted,
    budgets: budgetRows.map(toBudget),
    assignments: assignmentRows.map(toAssignment),
  };
}

/* ------------------------------------------------------------- offering batches */

export type NewBatchInput = {
  serviceDate: string;
  serviceCategory: string;
  counter1: string;
  counter2: string;
  lines: DenominationCount[];
  onlineMinor: number;
  checksMinor: number;
  notes?: string | undefined;
  churchId?: string | null | undefined;
};

export async function createBatch(input: NewBatchInput): Promise<FinanceResult<BatchRecord>> {
  try {
    const rule = batchRuleError(input.counter1, input.counter2);
    if (rule) return { ok: false, error: rule };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate)) return { ok: false, error: "Choose a service date." };

    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;

    const cashMinor = denominationsTotal(input.lines);
    const onlineMinor = Math.max(0, Math.trunc(input.onlineMinor));
    const checksMinor = Math.max(0, Math.trunc(input.checksMinor));
    const totalMinor = cashMinor + onlineMinor + checksMinor;
    if (totalMinor <= 0) return { ok: false, error: "A batch needs a counted amount above zero." };
    if (totalMinor > 100_000_000) return { ok: false, error: "That total looks wrong. Check the amounts." };

    const db = await getDb();
    const existing = await db.select({ id: offeringBatches.id }).from(offeringBatches);
    const id = `ofb_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(offeringBatches).values({
      id,
      churchId,
      serviceDate: input.serviceDate,
      serviceCategory: input.serviceCategory,
      counter1: input.counter1.trim(),
      counter2: input.counter2.trim(),
      cashMinor,
      onlineMinor,
      checksMinor,
      totalMinor,
      denominationsJson: JSON.stringify(input.lines.filter((line) => line.count > 0)),
      notes: input.notes?.trim() || null,
      status: "draft",
    });

    const [saved] = await db.select().from(offeringBatches).where(eq(offeringBatches.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The batch was saved but could not be read back." };

    const warning = await audit({
      action: "create",
      entity: "offering_batches",
      entityId: id,
      churchId,
      summary: `Counted offering batch ${input.serviceDate} — ${input.serviceCategory}`,
      after: { total: String(totalMinor), counters: `${input.counter1} / ${input.counter2}` },
    });

    return { ok: true, data: toBatch(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the offering batch.");
  }
}

/** Locking a batch posts the inflow to the ledger. Locked batches never change. */
export async function lockBatch(
  id: string,
  churchId?: string | null,
): Promise<FinanceResult<BatchRecord>> {
  try {
    const db = await getDb();
    const [row] = await db.select().from(offeringBatches).where(eq(offeringBatches.id, id)).limit(1);
    if (!row) return { ok: false, error: "That batch no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };
    if (row.status === "locked") return { ok: false, error: "This batch is already locked." };

    const rule = batchRuleError(row.counter1, row.counter2);
    if (rule) return { ok: false, error: rule };

    const lockedAt = new Date().toISOString();
    await db.update(offeringBatches).set({ status: "locked", lockedAt }).where(eq(offeringBatches.id, id));

    const db2 = await getDb();
    const txnCount = await db2.select({ id: financeTransactions.id }).from(financeTransactions);
    const txnId = `txn_${row.churchId.slice(-6)}_${String(txnCount.length + 1).padStart(3, "0")}`;
    const generalFund = await db2
      .select({ id: funds.id })
      .from(funds)
      .where(and(eq(funds.churchId, row.churchId), eq(funds.kind, "general")))
      .limit(1);

    await db2.insert(financeTransactions).values({
      id: txnId,
      churchId: row.churchId,
      fundId: generalFund[0]?.id ?? null,
      kind: "inflow",
      reference: `OFFERING-${id}`,
      memo: `Offering batch ${row.serviceDate} — ${row.serviceCategory}`,
      amountMinor: row.totalMinor,
      occurredAt: row.serviceDate,
      status: "posted",
      sourceType: "offering",
      sourceId: id,
    });

    const [saved] = await db.select().from(offeringBatches).where(eq(offeringBatches.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The batch was locked but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "offering_batches",
      entityId: id,
      churchId: row.churchId,
      summary: `Locked offering batch ${row.serviceDate} and posted ${row.totalMinor / 100} to the ledger`,
      before: { status: "draft" },
      after: { status: "locked", lockedAt },
    });

    return { ok: true, data: toBatch(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not lock the batch.");
  }
}

/* ------------------------------------------------------------------ donations */

export type NewDonationInput = {
  campaign: string;
  donorName?: string | undefined;
  anonymous: boolean;
  method: PaymentMethod;
  reference?: string | undefined;
  amount: string;
  receivedAt: string;
  fundId?: string | undefined;
  notes?: string | undefined;
  churchId?: string | null | undefined;
};

export async function createDonation(input: NewDonationInput): Promise<FinanceResult<DonationRecord>> {
  try {
    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;

    const amountMinor = parseMoneyToMinor(input.amount);
    if (amountMinor <= 0) return { ok: false, error: "Enter a donation amount above zero." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.receivedAt)) return { ok: false, error: "Choose the date received." };
    if (needsReference(input.method) && !input.reference?.trim()) {
      return { ok: false, error: "A reference or check number is required for this payment method." };
    }
    if (!input.anonymous && !input.donorName?.trim()) {
      return { ok: false, error: "Enter the donor name, or mark it anonymous." };
    }

    const db = await getDb();
    const existing = await db.select({ id: donations.id }).from(donations).where(eq(donations.churchId, churchId));
    const id = `don_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(donations).values({
      id,
      churchId,
      fundId: input.fundId?.trim() || null,
      campaign: input.campaign,
      donorName: input.anonymous ? null : (input.donorName?.trim() || null),
      anonymous: input.anonymous,
      method: input.method,
      reference: input.reference?.trim() || null,
      amountMinor,
      receivedAt: input.receivedAt,
      notes: input.notes?.trim() || null,
    });

    // A gift must land in the fund it was given for, so the fund balances on the
    // overview and reports are real. Post it to the ledger straight away.
    const txnCount = await db.select({ id: financeTransactions.id }).from(financeTransactions);
    const txnId = `txn_${churchId.slice(-6)}_${String(txnCount.length + 1).padStart(3, "0")}`;
    await db.insert(financeTransactions).values({
      id: txnId,
      churchId,
      fundId: input.fundId?.trim() || null,
      kind: "inflow",
      reference: `DONATION-${id}`,
      memo: `${input.campaign} — ${input.anonymous ? "anonymous" : input.donorName?.trim()}`,
      amountMinor,
      occurredAt: input.receivedAt,
      status: "posted",
      sourceType: "donation",
      sourceId: id,
    });

    const [saved] = await db.select().from(donations).where(eq(donations.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The donation was saved but could not be read back." };

    const warning = await audit({
      action: "create",
      entity: "donations",
      entityId: id,
      churchId,
      summary: `Recorded donation to ${input.campaign}`,
      after: { campaign: input.campaign, amount: String(amountMinor), method: input.method },
    });

    return { ok: true, data: toDonation(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not record the donation.");
  }
}

/* ------------------------------------------------------------------ expenses */

export type NewExpenseInput = {
  payee: string;
  purpose: string;
  category: string;
  amount: string;
  requestedBy: string;
  fundId?: string | undefined;
  attachmentUrl?: string | undefined;
  churchId?: string | null | undefined;
};

export async function createExpense(input: NewExpenseInput): Promise<FinanceResult<ExpenseRecord>> {
  try {
    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;

    const amountMinor = parseMoneyToMinor(input.amount);
    if (amountMinor <= 0) return { ok: false, error: "Enter an amount above zero." };
    if (!input.payee.trim()) return { ok: false, error: "Enter who is being paid." };
    if (!input.purpose.trim()) return { ok: false, error: "Describe what the expense is for." };
    if (!input.requestedBy.trim()) return { ok: false, error: "Name the person requesting this expense." };

    const db = await getDb();

    // Over-budget departments are flagged for special review before approval.
    const [budget] = await db
      .select()
      .from(budgets)
      .where(and(eq(budgets.churchId, churchId), eq(budgets.department, input.category)))
      .limit(1);
    if (budget && budget.approvedMinor > 0 && budget.spentMinor + amountMinor > budget.approvedMinor * 0.9) {
      return {
        ok: false,
        error: `${input.category} has used ${Math.round(((budget.spentMinor + amountMinor) / budget.approvedMinor) * 100)}% of its budget — get board review before requesting this expense.`,
      };
    }

    const existing = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.churchId, churchId));
    const id = `exp_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(expenses).values({
      id,
      churchId,
      fundId: input.fundId?.trim() || null,
      payee: input.payee.trim(),
      purpose: input.purpose.trim(),
      category: input.category,
      amountMinor,
      requestedBy: input.requestedBy.trim(),
      status: "requested",
      attachmentUrl: input.attachmentUrl?.trim() || null,
    });

    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The request was saved but could not be read back." };

    const warning = await audit({
      action: "create",
      entity: "expenses",
      entityId: id,
      churchId,
      summary: `Requested ${input.category} expense for ${input.payee}`,
      after: { amount: String(amountMinor), requestedBy: input.requestedBy, category: input.category },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the expense request.");
  }
}

export async function approveExpense(
  id: string,
  approver: string,
  churchId?: string | null,
  actorEmail?: unknown,
): Promise<FinanceResult<ExpenseRecord>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const guard = await authorizeRequest({ churchId: gate.id, resource: "finance.disbursements", action: "approve" });
    if (!guard.allowed) return { ok: false, error: guard.error };
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!row) return { ok: false, error: "That expense no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };

    const rule = approvalError({
      requester: row.requestedBy,
      approver,
      status: row.status as ExpenseStatus,
    });
    if (rule) return { ok: false, error: rule };

    await db.update(expenses).set({ status: "approved", approvedBy: approver.trim() }).where(eq(expenses.id, id));
    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The expense was approved but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "expenses",
      entityId: id,
      churchId: row.churchId,
      summary: `${approver} approved ${row.category} expense for ${row.payee}`,
      before: { status: row.status },
      after: { status: "approved", approvedBy: approver.trim() },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not approve the expense.");
  }
}

export async function approveExpenseAsSecond(
  id: string,
  approver: string,
  churchId?: string | null,
  actorEmail?: string | null,
): Promise<FinanceResult<ExpenseRecord>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const guard = await authorizeRequest({ churchId: gate.id, resource: "finance.disbursements", action: "verify" });
    if (!guard.allowed) return { ok: false, error: guard.error };
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!row) return { ok: false, error: "That expense no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };
    if (!requiresDualApproval(row.amountMinor)) {
      return { ok: false, error: "This request is below the dual-approval threshold." };
    }
    if (row.approvedBy && row.approvedBy.toLowerCase() === approver.trim().toLowerCase()) {
      return { ok: false, error: "The second approver must be a different person." };
    }
    if (!approver.trim()) return { ok: false, error: "Name the second approver." };
    if (row.secondApprover) return { ok: false, error: "This request already has its second approval." };

    await db.update(expenses).set({ secondApprover: approver.trim() }).where(eq(expenses.id, id));
    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The approval was saved but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "expenses",
      entityId: id,
      churchId: row.churchId,
      summary: `${approver} added the required second approval`,
      before: { secondApprover: row.secondApprover },
      after: { secondApprover: approver.trim() },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not record the second approval.");
  }
}

export async function rejectExpense(
  id: string,
  approver: string,
  reason: string,
  churchId?: string | null,
  actorEmail?: string | null,
): Promise<FinanceResult<ExpenseRecord>> {
  try {
    if (reason.trim().length < 5) return { ok: false, error: "A rejection needs a comment of at least 5 characters." };
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const guard = await authorizeRequest({ churchId: gate.id, resource: "finance.disbursements", action: "approve" });
    if (!guard.allowed) return { ok: false, error: guard.error };
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!row) return { ok: false, error: "That expense no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };
    if (row.status !== "requested") return { ok: false, error: "Only a request awaiting approval can be rejected." };
    if (row.requestedBy.trim().toLowerCase() === approver.trim().toLowerCase()) {
      return { ok: false, error: "The requester cannot decide on their own expense request." };
    }

    await db
      .update(expenses)
      .set({ status: "rejected", rejectedReason: reason.trim(), approvedBy: approver.trim() })
      .where(eq(expenses.id, id));
    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The decision was saved but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "expenses",
      entityId: id,
      churchId: row.churchId,
      summary: `${approver} rejected the ${row.category} expense`,
      before: { status: row.status },
      after: { status: "rejected", reason: reason.trim() },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not reject the expense.");
  }
}

export type DisburseInput = {
  method: DisbursementMethod;
  checkNo?: string | undefined;
  accountId?: string | undefined;
};

/** Paying an expense posts the outflow to the ledger. */
export async function disburseExpense(
  id: string,
  input: DisburseInput,
  churchId?: string | null,
): Promise<FinanceResult<ExpenseRecord>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const guard = await authorizeRequest({ churchId: gate.id, resource: "finance.disbursements", action: "approve" });
    if (!guard.allowed) return { ok: false, error: guard.error };
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!row) return { ok: false, error: "That expense no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };
    if (row.status !== "approved") return { ok: false, error: "Only an approved expense can be disbursed." };
    if (requiresDualApproval(row.amountMinor) && !row.secondApprover) {
      return { ok: false, error: "This amount needs a second approval (Senior Pastor or Board member) before payment." };
    }
    if (input.method === "check" && !input.checkNo?.trim()) {
      return { ok: false, error: "Enter the check number." };
    }

    const paidAt = today();
    await db
      .update(expenses)
      .set({ status: "paid", method: input.method, checkNo: input.checkNo?.trim() || null, paidAt })
      .where(eq(expenses.id, id));

    const txnCount = await db.select({ id: financeTransactions.id }).from(financeTransactions);
    const txnId = `txn_${row.churchId.slice(-6)}_${String(txnCount.length + 1).padStart(3, "0")}`;
    await db.insert(financeTransactions).values({
      id: txnId,
      churchId: row.churchId,
      accountId: input.accountId?.trim() || null,
      fundId: row.fundId,
      kind: "outflow",
      reference: input.checkNo?.trim() ? `CHECK-${input.checkNo.trim()}` : `EXPENSE-${id}`,
      memo: `${row.category} — ${row.payee}`,
      amountMinor: row.amountMinor,
      occurredAt: paidAt,
      status: "posted",
      sourceType: "expense",
      sourceId: id,
    });

    // Keep the budget line's spent total in step with the ledger.
    await db
      .update(budgets)
      .set({ spentMinor: sqlAdd(row.amountMinor) })
      .where(and(eq(budgets.churchId, row.churchId), eq(budgets.department, row.category)));

    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The expense was paid but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "expenses",
      entityId: id,
      churchId: row.churchId,
      summary: `Disbursed ${row.category} expense for ${row.payee} by ${input.method}`,
      before: { status: row.status },
      after: { status: "paid", method: input.method, checkNo: input.checkNo ?? null },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not disburse the expense.");
  }
}

/** Golden Rule 3 — void instead of delete, with a mandatory reason. */
export async function voidExpense(
  id: string,
  reason: string,
  churchId?: string | null,
): Promise<FinanceResult<ExpenseRecord>> {
  try {
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!row) return { ok: false, error: "That expense no longer exists." };
    if (!(await rowBelongsTo(row.churchId, churchId))) return { ok: false, error: otherChurchMessage };
    const rule = voidError(row.status as ExpenseStatus, reason);
    if (rule) return { ok: false, error: rule };

    await db.update(expenses).set({ status: "void", rejectedReason: reason.trim() }).where(eq(expenses.id, id));

    // If the money had already gone out, the budget line must give it back too —
    // otherwise a corrected bill keeps eating the department's allowance.
    if (row.status === "paid") {
      await db
        .update(budgets)
        .set({ spentMinor: sql.raw(`max(0, spent_minor - ${Math.trunc(row.amountMinor)})`) })
        .where(and(eq(budgets.churchId, row.churchId), eq(budgets.department, row.category)));
    }

    const txnCount = await db.select({ id: financeTransactions.id }).from(financeTransactions);
    const txnId = `txn_${row.churchId.slice(-6)}_${String(txnCount.length + 1).padStart(3, "0")}`;
    await db.insert(financeTransactions).values({
      id: txnId,
      churchId: row.churchId,
      fundId: row.fundId,
      kind: "inflow",
      reference: `VOID-${id}`,
      memo: `Reversal: ${reason.trim()}`,
      amountMinor: row.amountMinor,
      occurredAt: today(),
      status: "posted",
      sourceType: "adjustment",
      sourceId: id,
    });

    const [saved] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The expense was voided but could not be read back." };

    const warning = await audit({
      action: "update",
      entity: "expenses",
      entityId: id,
      churchId: row.churchId,
      summary: `Voided the ${row.category} expense for ${row.payee}: ${reason.trim()}`,
      before: { status: row.status },
      after: { status: "void", reason: reason.trim() },
    });

    return { ok: true, data: toExpense(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not void the expense.");
  }
}

/** Small helper so the budget update stays a single SQL statement. */
function sqlAdd(amountMinor: number) {
  return sql.raw(`spent_minor + ${Math.trunc(amountMinor)}`);
}

/* ------------------------------------------------------------------- funds */

export async function createAccount(input: {
  name: string;
  kind: AccountKind;
  fundId?: string | undefined;
  openingBalance?: string | undefined;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<NonNullable<FinanceSnapshot["accounts"]>[number]>> {
  try {
    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;
    if (!input.name.trim()) return { ok: false, error: "Give the account a name." };
    const openingMinor = parseMoneyToMinor(input.openingBalance ?? "0");

    const db = await getDb();
    const existing = await db.select({ id: financeAccounts.id }).from(financeAccounts).where(eq(financeAccounts.churchId, churchId));
    const id = `acc_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(financeAccounts).values({
      id,
      churchId,
      fundId: input.fundId?.trim() || null,
      name: input.name.trim(),
      kind: input.kind,
      openingBalance: openingMinor,
    });

    const warning = await audit({
      action: "create",
      entity: "finance_accounts",
      entityId: id,
      churchId,
      summary: `Added account ${input.name.trim()}`,
      after: { name: input.name.trim(), kind: input.kind, opening: String(openingMinor) },
    });

    return {
      ok: true,
      data: { id, name: input.name.trim(), kind: input.kind, fundId: input.fundId, openingMinor, balanceMinor: openingMinor },
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return fail(error, "Could not add the account.");
  }
}

/* ------------------------------------------------------------------ budgets */

export async function createBudget(input: {
  department: string;
  period: string;
  approved: string;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<BudgetRecord>> {
  try {
    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;
    if (!input.department.trim()) return { ok: false, error: "Choose or name the department." };
    const approvedMinor = parseMoneyToMinor(input.approved);
    if (approvedMinor <= 0) return { ok: false, error: "Enter an approved budget above zero." };

    const db = await getDb();
    const existing = await db.select({ id: budgets.id }).from(budgets).where(eq(budgets.churchId, churchId));
    const id = `bgt_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(budgets).values({
      id,
      churchId,
      department: input.department.trim(),
      period: input.period.trim(),
      approvedMinor,
      spentMinor: 0,
    });

    const warning = await audit({
      action: "create",
      entity: "budgets",
      entityId: id,
      churchId,
      summary: `Set ${input.department.trim()} budget for ${input.period}`,
      after: { department: input.department.trim(), approved: String(approvedMinor) },
    });

    return {
      ok: true,
      data: { id, department: input.department.trim(), period: input.period, approvedMinor, spentMinor: 0 },
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return fail(error, "Could not create the budget.");
  }
}

/* ------------------------------------------------------- finance assignments */

export async function saveAssignment(input: {
  fullName: string;
  email?: string | undefined;
  roleSlug: string;
  permissions: Record<string, boolean>;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<AssignmentRecord>> {
  try {
    const gate = await requireChurchId(input.churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const churchId = gate.id;
    if (!input.fullName.trim()) return { ok: false, error: "Enter the person's name." };

    const db = await getDb();
    const existing = await db.select({ id: financeAssignments.id }).from(financeAssignments).where(eq(financeAssignments.churchId, churchId));
    const id = `fas_${churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db.insert(financeAssignments).values({
      id,
      churchId,
      fullName: input.fullName.trim(),
      email: input.email?.trim() || null,
      roleSlug: input.roleSlug,
      permissionsJson: JSON.stringify(input.permissions),
      status: "active",
    });

    const warning = await audit({
      action: "create",
      entity: "finance_assignments",
      entityId: id,
      churchId,
      summary: `Assigned ${input.fullName.trim()} as ${input.roleSlug}`,
      after: { role: input.roleSlug },
    });

    return {
      ok: true,
      data: {
        id,
        fullName: input.fullName.trim(),
        email: input.email,
        roleSlug: input.roleSlug,
        status: "active",
        permissions: parsePermissions(JSON.stringify(input.permissions)),
      },
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return fail(error, "Could not assign the finance role.");
  }
}

/* ------------------------------------------------------- Sunday cash chain */

async function readBatch(id: string, churchId?: string | null) {
  const db = await getDb();
  const [row] = await db.select().from(offeringBatches).where(eq(offeringBatches.id, id)).limit(1);
  if (!row) return { row: undefined, error: "That batch no longer exists." } as const;
  if (!(await rowBelongsTo(row.churchId, churchId))) return { row: undefined, error: otherChurchMessage } as const;
  return { row, error: undefined } as const;
}

/**
 * Step 1 — the head usher seals the bag at the end of service and names it.
 * Nothing is posted to the ledger here: the money is only located, not counted.
 */
export async function recordCollection(input: {
  id: string;
  bagNo: string;
  headUsher: string;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<BatchRecord>> {
  try {
    if (!input.bagNo.trim()) return { ok: false, error: "Enter the sealed bag number." };
    if (!input.headUsher.trim()) return { ok: false, error: "Name the head usher who collected the bag." };
    const { row, error } = await readBatch(input.id, input.churchId);
    if (!row) return { ok: false, error: error ?? "That batch no longer exists." };
    if (row.handoverAt) return { ok: false, error: "That money already left the counting room; the bag cannot be changed now." };

    const db = await getDb();
    await db
      .update(offeringBatches)
      .set({
        bagNo: input.bagNo.trim(),
        headUsher: input.headUsher.trim(),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(offeringBatches.id, input.id));

    const warning = await audit({
      action: "update",
      entity: "offering_batches",
      entityId: input.id,
      churchId: row.churchId,
      summary: `Bag ${input.bagNo.trim()} collected by ${input.headUsher.trim()}`,
      before: { bag_no: row.bagNo, head_usher: row.headUsher },
      after: { bag_no: input.bagNo.trim(), head_usher: input.headUsher.trim() },
    });
    const saved = await toBatchById(input.id);
    if (!saved) return { ok: false, error: "The collection was saved but could not be read back." };
    return { ok: true, data: saved, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not record the collection.");
  }
}

/**
 * Step 3 — the two counters sign the total over to the treasury.
 * Both names are on the record afterwards, and the chain can no longer be
 * rewound: the batch freezes at the handover point.
 */
export async function recordHandover(input: {
  id: string;
  handedBy: string;
  receivedBy: string;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<BatchRecord>> {
  try {
    const { row, error } = await readBatch(input.id, input.churchId);
    if (!row) return { ok: false, error: error ?? "That batch no longer exists." };
    const rule = handoverRuleError(toBatch(row), input.handedBy, input.receivedBy);
    if (rule) return { ok: false, error: rule };

    const handoverAt = new Date().toISOString();
    const db = await getDb();
    await db
      .update(offeringBatches)
      .set({
        handoverAt,
        notes: [row.notes, `Handed over by ${input.handedBy.trim()} to ${input.receivedBy.trim()}.`]
          .filter((part) => part && part.trim())
          .join(" "),
        updatedAt: handoverAt,
      })
      .where(eq(offeringBatches.id, input.id));

    const warning = await audit({
      action: "update",
      entity: "offering_batches",
      entityId: input.id,
      churchId: row.churchId,
      summary: `Handed over ${row.totalMinor / 100} from ${input.handedBy.trim()} to ${input.receivedBy.trim()}`,
      before: { handover_at: row.handoverAt },
      after: { handover_at: handoverAt },
    });
    const saved = await toBatchById(input.id);
    if (!saved) return { ok: false, error: "The handover was saved but could not be read back." };
    return { ok: true, data: saved, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not record the handover.");
  }
}

/**
 * Step 4 — the treasury banks the money and records the slip reference.
 * The batch is locked at the same moment, which posts the inflow to the ledger:
 * the ledger entry therefore means "counted, handed over and banked", not just
 * "counted".
 */
export async function recordDeposit(input: {
  id: string;
  depositMinor: number;
  reference: string;
  churchId?: string | null | undefined;
}): Promise<FinanceResult<BatchRecord>> {
  try {
    const { row, error } = await readBatch(input.id, input.churchId);
    if (!row) return { ok: false, error: error ?? "That batch no longer exists." };
    const rule = depositRuleError(toBatch(row), input.depositMinor, input.reference);
    if (rule) return { ok: false, error: rule };

    const depositAt = new Date().toISOString();
    const db = await getDb();
    const generalFund = await db
      .select({ id: funds.id })
      .from(funds)
      .where(and(eq(funds.churchId, row.churchId), eq(funds.kind, "general")))
      .limit(1);
    const existing = await db.select({ id: financeTransactions.id }).from(financeTransactions);
    const txnId = `txn_${row.churchId.slice(-6)}_${String(existing.length + 1).padStart(3, "0")}`;

    await db
      .update(offeringBatches)
      .set({
        depositRef: input.reference.trim(),
        depositAt,
        depositMinor: input.depositMinor,
        status: "locked",
        lockedAt: depositAt,
        updatedAt: depositAt,
      })
      .where(eq(offeringBatches.id, input.id));

    // Only what actually reached the bank is posted, so a short deposit leaves
    // the difference visible instead of silently overstating the ledger.
    await db.insert(financeTransactions).values({
      id: txnId,
      churchId: row.churchId,
      fundId: generalFund[0]?.id ?? null,
      kind: "inflow",
      reference: `DEPOSIT-${row.id}-${input.reference.trim()}`,
      memo: `Offering ${row.serviceDate} — ${row.serviceCategory} banked`,
      amountMinor: input.depositMinor,
      occurredAt: depositAt.slice(0, 10),
      status: "posted",
      sourceType: "offering",
      sourceId: row.id,
    });

    const warning = await audit({
      action: "update",
      entity: "offering_batches",
      entityId: row.id,
      churchId: row.churchId,
      summary: `Banked ${input.depositMinor / 100} against ${row.totalMinor / 100} counted — ref ${input.reference.trim()}`,
      before: { deposit_at: row.depositAt, deposit_minor: String(row.depositMinor) },
      after: { deposit_at: depositAt, deposit_minor: String(input.depositMinor), deposit_ref: input.reference.trim() },
    });
    const saved = await toBatchById(row.id);
    if (!saved) return { ok: false, error: "The deposit was saved but could not be read back." };
    return { ok: true, data: saved, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not record the deposit.");
  }
}

async function toBatchById(id: string): Promise<BatchRecord | undefined> {
  const db = await getDb();
  const [row] = await db.select().from(offeringBatches).where(eq(offeringBatches.id, id)).limit(1);
  return row ? toBatch(row) : undefined;
}

/** The chain line for one batch, used by the treasury screen. */
export function batchChainLine(batch: BatchRecord): string {
  return cashChainSummary(batch);
}
