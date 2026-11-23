import { requirePortalAccess } from "@/lib/auth-session.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadFinance } from "./finance.server";
import type { FinanceSnapshot } from "./finance-directory";
import { parseMoneyToMinor } from "./finance-directory";
import { personPermissionSnapshot } from "@/features/permissions/permissions.server";

// Client-callable server functions for the Church Finance module.
// They validate input only; database work stays in finance.server.ts.
// Money arrives as a decimal string ("1250.50") and is validated there.

export const loadFinanceFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: z.string().min(1).nullish() }).catch({ churchId: undefined }).parse(data ?? {}),
  )
  .handler(async ({ data }): Promise<FinanceSnapshot> => {
    const access = await requirePortalAccess(data.churchId, "finance", "read");
    const snapshot = await loadFinance(access.churchId);
    if (!access.person) return snapshot;
    const { permissions } = await personPermissionSnapshot(access.churchId, access.person.id);
    const read = (resource: string) => Boolean(permissions[resource]?.["read"]);
    const summary = read("finance.overview") || read("finance.reports");
    return { ...snapshot, funds: read("finance.funds") || summary ? snapshot.funds : [], accounts: read("finance.funds") || summary ? snapshot.accounts : [], batches: read("finance.tithes") ? snapshot.batches : [], donations: read("finance.donations") ? snapshot.donations : [], expenses: read("finance.expenses") ? snapshot.expenses : [], transactions: read("finance.transactions") || summary ? snapshot.transactions : [], budgets: read("finance.budgets") ? snapshot.budgets : [], assignments: read("finance.users") ? snapshot.assignments : [] };
  });

const churchRef = z.string().min(1).nullish();

const newBatch = z.object({
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a service date."),
  serviceCategory: z.string().min(1, "Choose the service."),
  counter1: z.string().trim().min(1, "Name the first counter."),
  counter2: z.string().trim().min(1, "Name the second counter."),
  lines: z.array(z.object({ value: z.number().int().min(1), count: z.number().int().min(0).max(9999) })).max(20),
  onlineMinor: z.number().int().min(0).default(0),
  checksMinor: z.number().int().min(0).default(0),
  notes: z.string().optional(),
  churchId: churchRef,
});

export const createBatchFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => newBatch.parse(data))
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.tithes", "write"); data.churchId = access.churchId;
    const { createBatch } = await import("./finance.server");
    return createBatch(data);
  });

export const lockBatchFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().min(1), churchId: churchRef }).parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve"); data.churchId = access.churchId;
    const { lockBatch } = await import("./finance.server");
    return lockBatch(data.id, data.churchId);
  });

const newDonation = z.object({
  campaign: z.string().min(1, "Choose a campaign."),
  donorName: z.string().optional(),
  anonymous: z.boolean().default(false),
  method: z.enum(["cash", "bank-transfer", "check", "gcash", "maya", "in-kind"]),
  reference: z.string().optional(),
  amount: z.string().min(1, "Enter an amount."),
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date received."),
  fundId: z.string().optional(),
  notes: z.string().optional(),
  churchId: churchRef,
});

export const createDonationFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => newDonation.parse(data))
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.donations", "write"); data.churchId = access.churchId;
    const { createDonation } = await import("./finance.server");
    return createDonation(data);
  });

const newExpense = z.object({
  payee: z.string().trim().min(1, "Enter who is being paid."),
  purpose: z.string().trim().min(1, "Describe the expense."),
  category: z.string().min(1, "Choose a budget category."),
  amount: z.string().min(1, "Enter an amount."),
  requestedBy: z.string().trim().min(1, "Name the requester."),
  fundId: z.string().optional(),
  attachmentUrl: z.string().optional(),
  churchId: churchRef,
});

export const createExpenseFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => newExpense.parse(data))
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "write"); data.churchId = access.churchId; if (access.person) data.requestedBy = access.person.id;
    const { createExpense } = await import("./finance.server");
    return createExpense(data);
  });

export const approveExpenseFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        approver: z.string().trim().min(1, "Name the approver."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve"); data.churchId = access.churchId; if (access.person) data.approver = access.person.id;
    const { approveExpense } = await import("./finance.server");
    return approveExpense(data.id, data.approver, data.churchId);
  });

export const secondApprovalFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        approver: z.string().trim().min(1, "Name the second approver."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve"); data.churchId = access.churchId; if (access.person) data.approver = access.person.id;
    const { approveExpenseAsSecond } = await import("./finance.server");
    return approveExpenseAsSecond(data.id, data.approver, data.churchId);
  });

export const rejectExpenseFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        approver: z.string().trim().min(1, "Name the approver."),
        reason: z.string().trim().min(5, "A rejection needs a comment of at least 5 characters."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve"); data.churchId = access.churchId; if (access.person) data.approver = access.person.id;
    const { rejectExpense } = await import("./finance.server");
    return rejectExpense(data.id, data.approver, data.reason, data.churchId);
  });

export const disburseExpenseFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        method: z.enum(["check", "petty-cash", "bank-transfer"]),
        checkNo: z.string().optional(),
        accountId: z.string().optional(),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "write"); data.churchId = access.churchId;
    const { disburseExpense } = await import("./finance.server");
    return disburseExpense(
      data.id,
      { method: data.method, checkNo: data.checkNo, accountId: data.accountId },
      data.churchId,
    );
  });

export const voidExpenseFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        reason: z.string().trim().min(5, "A void needs a reason of at least 5 characters."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.expenses", "delete"); data.churchId = access.churchId;
    const { voidExpense } = await import("./finance.server");
    return voidExpense(data.id, data.reason, data.churchId);
  });

export const createAccountFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        name: z.string().trim().min(1, "Give the account a name."),
        kind: z.enum(["bank", "petty-cash", "e-wallet"]),
        fundId: z.string().optional(),
        openingBalance: z.string().optional(),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.funds", "write"); data.churchId = access.churchId;
    const { createAccount } = await import("./finance.server");
    return createAccount(data);
  });

export const createBudgetFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        department: z.string().trim().min(1, "Choose a department."),
        period: z.string().trim().min(1, "Choose a period."),
        approved: z.string().min(1, "Enter the approved amount."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.budgets", "write"); data.churchId = access.churchId;
    const { createBudget } = await import("./finance.server");
    return createBudget(data);
  });

export const saveAssignmentFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        fullName: z.string().trim().min(1, "Enter the person's name."),
        email: z.string().email().optional().or(z.literal("")),
        roleSlug: z.string().min(1, "Choose a finance role."),
        permissions: z.record(z.string(), z.boolean()),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.users", "delegate"); data.churchId = access.churchId;
    const { saveAssignment } = await import("./finance.server");
    return saveAssignment({ ...data, email: data.email || undefined });
  });

/* ------------------------------------------------ Sunday cash chain */
// Each step of the sealed-bag chain is its own guarded server function, so a
// browser that only shows the counting screen cannot record a bank deposit.

export const recordCollectionFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        bagNo: z.string().trim().min(1, "Enter the sealed bag number."),
        headUsher: z.string().trim().min(1, "Name the head usher who collected the bag."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.tithes", "write"); data.churchId = access.churchId;
    const { recordCollection } = await import("./finance.server");
    return recordCollection(data);
  });

export const recordHandoverFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        handedBy: z.string().trim().min(1, "Name the counter handing the money over."),
        receivedBy: z.string().trim().min(1, "Name the treasury officer receiving the money."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve"); data.churchId = access.churchId;
    const { recordHandover } = await import("./finance.server");
    return recordHandover(data);
  });

export const recordDepositFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        amount: z.string().min(1, "Enter the amount that reached the bank."),
        reference: z.string().trim().min(1, "Enter the deposit slip reference."),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve"); data.churchId = access.churchId;
    const minor = parseMoneyToMinor(data.amount);
    if (minor === undefined) return { ok: false as const, error: "Enter the amount as a number, for example 1250.50." };
    const { recordDeposit } = await import("./finance.server");
    return recordDeposit({ id: data.id, depositMinor: minor, reference: data.reference, churchId: data.churchId });
  });
