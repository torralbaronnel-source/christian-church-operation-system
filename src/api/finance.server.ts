import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import type { FinanceSnapshot } from "@/features/finance/finance-directory";
import { parseMoneyToMinor } from "@/features/finance/finance-directory";
import { personPermissionSnapshot } from "@/features/permissions/permissions.server";
import { financeResource, financeSectionIds } from "@/lib/finance-sections";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import {
  churchRefSchema,
  donationInputSchema,
  expenseInputSchema,
  sundayBatchInputSchema,
} from "@/schemas/finance.schema";

// The Church Finance endpoints, served by the `ccos-api` worker.
//
// Transport only: each handler parses the same input the app parsed, calls the
// same `requirePortalAccess(…, "finance.<area>", …)` guard and the same
// `finance.server.ts` function. Money still arrives as a decimal string and is
// validated there, and the county chain still has one guarded step per action,
// so a screen that only shows the counting form cannot record a deposit.

const churchRef = churchRefSchema;

/**
 * Read access on any one finance grant.
 *
 * The books answer to whoever may already see money in this church, so a
 * treasurer is never blocked by a sub-module the platform added later. A
 * signed-out caller or a request aimed at another church keeps its own
 * message — only "this role cannot read that" is worth another try.
 */
async function requireAnyFinanceRead(churchId: string | null | undefined, resources: string[]) {
  let lastError: unknown;
  for (const resource of resources) {
    try {
      return await requirePortalAccess(churchId, resource, "read");
    } catch (error) {
      lastError = error;
      if ((error instanceof Error ? error.message : String(error)) !== "Permission denied.") throw error;
    }
  }
  throw lastError;
}

export const financeApi = new Hono();

financeApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

// The overview is read-filtered per area, exactly as the app did it: a finance
// user with only tithes access must not receive the expense ledger.
financeApi.post("/load", async (c) => {
  const data = z.object({ churchId: churchRef }).parse((await readBody(c)) ?? {});
  // A counting-team seat holds `finance.tithes` and nothing else, so the page has to
  // open for it too: read on the module itself, or read on any one of its sub-modules.
  // Only "this role cannot read that" is worth another try — a signed-out caller or a
  // request aimed at another church keeps its own message.
  const targets = ["finance", ...financeSectionIds.map(financeResource)];
  let access: Awaited<ReturnType<typeof requirePortalAccess>> | undefined;
  let lastError: unknown;
  for (const resource of targets) {
    try {
      access = await requirePortalAccess(data.churchId, resource, "read");
      break;
    } catch (error) {
      lastError = error;
      if ((error instanceof Error ? error.message : String(error)) !== "Permission denied.") throw error;
    }
  }
  if (!access) throw lastError;
  const { loadFinance } = await import("@/features/finance/finance.server");
  const snapshot: FinanceSnapshot = await loadFinance(access.churchId);
  if (!access.person) return c.json(snapshot);
  const { permissions } = await personPermissionSnapshot(access.churchId, access.person.id);
  const read = (resource: string) => Boolean(permissions[resource]?.["read"]);
  const summary = read("finance.overview") || read("finance.reports");
  return c.json({
    ...snapshot,
    funds: read("finance.funds") || summary ? snapshot.funds : [],
    accounts: read("finance.funds") || summary ? snapshot.accounts : [],
    batches: read("finance.tithes") ? snapshot.batches : [],
    donations: read("finance.donations") ? snapshot.donations : [],
    expenses: read("finance.expenses") ? snapshot.expenses : [],
    transactions: read("finance.transactions") || summary ? snapshot.transactions : [],
    budgets: read("finance.budgets") ? snapshot.budgets : [],
    giving: read("finance.tithes") ? snapshot.giving : [],
  });
});

/**
 * One entry's history, for the drawer.
 *
 * Read-only, and asked for only when a drawer is actually opened, so the page
 * itself pays nothing for it. The guard accepts any finance read the caller
 * already holds, because the drawer is reachable from the dashboard as well as
 * from the ledger list.
 */
financeApi.post("/ledger/history", async (c) => {
  const data = z
    .object({ churchId: churchRef, reference: z.string().trim().min(1).max(120) })
    .parse(await readBody(c));
  const access = await requireAnyFinanceRead(data.churchId, [
    "finance.transactions",
    "finance.overview",
    "finance.reports",
  ]);
  const { readLedgerHistory } = await import("@/features/finance/ledger.server");
  return c.json({ entries: await readLedgerHistory(data.reference, access.churchId) });
});

financeApi.post("/batch/create", async (c) => {
  const data = sundayBatchInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "write");
  const { createBatch } = await import("@/features/finance/finance.server");
  return c.json(await createBatch({ ...data, churchId: access.churchId }));
});

financeApi.post("/batch/lock", async (c) => {
  const data = z.object({ id: z.string().min(1), churchId: churchRef }).parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve");
  const { lockBatch } = await import("@/features/finance/finance.server");
  return c.json(await lockBatch(data.id, access.churchId));
});

financeApi.post("/donation/create", async (c) => {
  const data = donationInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.donations", "write");
  const { createDonation } = await import("@/features/finance/finance.server");
  return c.json(await createDonation({ ...data, churchId: access.churchId }));
});

financeApi.post("/expense/create", async (c) => {
  const data = expenseInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "write");
  // The requester recorded against the expense is the signed-in person, not the
  // name typed in the form, so a record cannot claim someone else raised it.
  const requestedBy = access.person ? access.person.id : data.requestedBy;
  const { createExpense } = await import("@/features/finance/finance.server");
  return c.json(await createExpense({ ...data, requestedBy, churchId: access.churchId }));
});

financeApi.post("/expense/approve", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      approver: z.string().trim().min(1, "Name the approver."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve");
  const approver = access.person ? access.person.id : data.approver;
  const { approveExpense } = await import("@/features/finance/finance.server");
  return c.json(await approveExpense(data.id, approver, access.churchId));
});

financeApi.post("/expense/second-approval", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      approver: z.string().trim().min(1, "Name the second approver."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve");
  const approver = access.person ? access.person.id : data.approver;
  const { approveExpenseAsSecond } = await import("@/features/finance/finance.server");
  return c.json(await approveExpenseAsSecond(data.id, approver, access.churchId));
});

financeApi.post("/expense/reject", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      approver: z.string().trim().min(1, "Name the approver."),
      reason: z.string().trim().min(5, "A rejection needs a comment of at least 5 characters."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "approve");
  const approver = access.person ? access.person.id : data.approver;
  const { rejectExpense } = await import("@/features/finance/finance.server");
  return c.json(await rejectExpense(data.id, approver, data.reason, access.churchId));
});

financeApi.post("/expense/disburse", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      method: z.enum(["check", "petty-cash", "bank-transfer"]),
      checkNo: z.string().optional(),
      accountId: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "write");
  const { disburseExpense } = await import("@/features/finance/finance.server");
  return c.json(
    await disburseExpense(
      data.id,
      { method: data.method, checkNo: data.checkNo, accountId: data.accountId },
      access.churchId,
    ),
  );
});

financeApi.post("/expense/void", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      reason: z.string().trim().min(5, "A void needs a reason of at least 5 characters."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "delete");
  const { voidExpense } = await import("@/features/finance/finance.server");
  return c.json(await voidExpense(data.id, data.reason, access.churchId));
});

// A church files the paper behind an expense: a receipt, a quotation, a bill.
//
// The bytes go into the church's own `financial-documents` folder, so one
// church's receipt can never be reached from another church's books. The file
// rules are the ones the bucket already enforces (PDF, CSV, PNG, JPEG, WebP at
// 8 MB), decided in `storage-rules` so this route cannot decide them differently.
financeApi.post("/receipt", async (c) => {
  const data = z
    .object({
      fileName: z.string().trim().min(1, "Choose a file to attach."),
      contentType: z.string().trim().min(1, "Choose a file to attach."),
      dataBase64: z.string().min(1, "Choose a file to attach."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  // Writing the paper behind an expense is an expense duty, not a fund or a
  // report one: filing a receipt must not need the power to move money.
  const access = await requirePortalAccess(data.churchId, "finance.expenses", "write");
  const { churchObjectKey, uploadProblem } = await import("@/lib/storage-rules");
  const { putObject, publicObjectUrl } = await import("@/lib/storage.server");

  const bytes = Uint8Array.from(atob(data.dataBase64), (char) => char.charCodeAt(0));
  const problem = uploadProblem({
    category: "financial-documents",
    contentType: data.contentType,
    byteLength: bytes.length,
  });
  if (problem) return c.json({ error: problem }, 400);

  const key = churchObjectKey({
    churchId: access.churchId,
    category: "financial-documents",
    fileName: data.fileName,
  });
  await putObject(key, bytes, data.contentType);
  return c.json({ ok: true, url: publicObjectUrl(key), key });
});

financeApi.post("/account/create", async (c) => {
  const data = z
    .object({
      name: z.string().trim().min(1, "Give the account a name."),
      kind: z.enum(["bank", "petty-cash", "e-wallet"]),
      fundId: z.string().optional(),
      openingBalance: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.funds", "write");
  const { createAccount } = await import("@/features/finance/finance.server");
  return c.json(await createAccount({ ...data, churchId: access.churchId }));
});

financeApi.post("/budget/create", async (c) => {
  const data = z
    .object({
      department: z.string().trim().min(1, "Choose a department."),
      period: z.string().trim().min(1, "Choose a period."),
      approved: z.string().min(1, "Enter the approved amount."),
      ministryId: z.string().optional(),
      fiscalYear: z.number().int().min(2000).max(2100).optional(),
      allocatedFundId: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.budgets", "write");
  const { createBudget } = await import("@/features/finance/finance.server");
  return c.json(await createBudget({ ...data, churchId: access.churchId }));
});

/* ------------------------------------------------ Sunday cash chain */
// Each step is its own guarded endpoint, so a browser that only shows the
// counting form cannot record a bank deposit.

financeApi.post("/cash/collection", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      bagNo: z.string().trim().min(1, "Enter the sealed bag number."),
      headUsher: z.string().trim().min(1, "Name the head usher who collected the bag."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "write");
  const { recordCollection } = await import("@/features/finance/finance.server");
  return c.json(await recordCollection({ ...data, churchId: access.churchId }));
});

financeApi.post("/cash/handover", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      handedBy: z.string().trim().min(1, "Name the counter handing the money over."),
      receivedBy: z.string().trim().min(1, "Name the treasury officer receiving the money."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve");
  const { recordHandover } = await import("@/features/finance/finance.server");
  return c.json(await recordHandover({ ...data, churchId: access.churchId }));
});

financeApi.post("/cash/deposit", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      amount: z.string().min(1, "Enter the amount that reached the bank."),
      reference: z.string().trim().min(1, "Enter the deposit slip reference."),
      accountId: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "approve");
  const minor = parseMoneyToMinor(data.amount);
  // The app answered this itself before touching the database; the worker gives
  // the same answer rather than pushing an unreadable amount down a level.
  if (minor === undefined) {
    return c.json({ ok: false, error: "Enter the amount as a number, for example 1250.50." });
  }
  const { recordDeposit } = await import("@/features/finance/finance.server");
  return c.json(
    await recordDeposit({
      id: data.id,
      depositMinor: minor,
      reference: data.reference,
      depositAccountId: data.accountId,
      churchId: access.churchId,
    }),
  );
});

financeApi.post("/transfer", async (c) => {
  const data = z
    .object({
      fromAccountId: z.string().min(1, "Choose the account the money leaves."),
      toAccountId: z.string().min(1, "Choose the account the money reaches."),
      amount: z.string().min(1, "Enter an amount."),
      reference: z.string().trim().min(1, "Enter a reference for the transfer."),
      fee: z.string().optional(),
      occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the transfer date.").optional(),
      notes: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.funds", "write");
  const { transferBetweenAccounts } = await import("@/features/finance/finance.server");
  return c.json(await transferBetweenAccounts({ ...data, churchId: access.churchId }));
});

/* ------------------------------------------------------------ member giving */
// Recording a gift names the giver; it never posts new income, because the
// money already arrived as an offering batch or a donation. The statement read
// is filtered separately so a finance user without the donations grant cannot
// pull a member's giving history.

financeApi.post("/giving/create", async (c) => {
  const data = z
    .object({
      memberId: z.string().min(1, "Choose the member this giving belongs to."),
      batchId: z.string().optional(),
      envelopeNo: z.string().optional(),
      givingType: z.enum(["tithe", "offering", "building", "missions", "thanksgiving", "special"]),
      amount: z.string().min(1, "Enter an amount."),
      method: z.enum(["cash", "bank-transfer", "check", "gcash", "maya"]),
      referenceNo: z.string().optional(),
      receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date received."),
      isConfidential: z.boolean().default(false),
      notes: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "write");
  const { createGiving } = await import("@/features/finance/finance.server");
  return c.json(await createGiving({ ...data, churchId: access.churchId }));
});

financeApi.post("/giving/members", async (c) => {
  const data = z
    .object({
      query: z.string().default(""),
      limit: z.number().int().min(1).max(20).default(8),
      churchId: churchRef,
    })
    .parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "finance.tithes", "read");
  const { searchGivingMembers } = await import("@/features/finance/finance.server");
  return c.json(await searchGivingMembers(data.query, access.churchId, data.limit));
});

financeApi.post("/giving/statement", async (c) => {
  const data = z
    .object({
      memberId: z.string().min(1, "Choose a member."),
      year: z.number().int().min(2000).max(2100),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  // A statement is individual giving detail, so it answers to the donations
  // grant rather than to a counting-only login.
  const access = await requirePortalAccess(data.churchId, "finance.donations", "read");
  const { givingStatement } = await import("@/features/finance/finance.server");
  return c.json(await givingStatement(data.memberId, data.year, access.churchId));
});

// ── Accounting core: the ledger, BIR and QuickBooks ──────────────────────
//
// Transport only, like everything above: the rules live in
// features/finance/ledger-directory.ts and the work in ledger.server.ts.

financeApi.post("/ledger/load", async (c) => {
  const data = z
    .object({
      year: z.number().int().min(2000).max(2100).optional(),
      throughMonth: z.number().int().min(1).max(12).optional(),
      churchId: churchRef,
    })
    .parse((await readBody(c)) ?? {});
  const access = await requireAnyFinanceRead(data.churchId, ["finance", ...financeSectionIds.map(financeResource)]);
  const { loadLedger } = await import("@/features/finance/ledger.server");
  return c.json(
    await loadLedger(access.churchId, {
      ...(data.year ? { year: data.year } : {}),
      ...(data.throughMonth ? { throughMonth: data.throughMonth } : {}),
    }),
  );
});

financeApi.post("/ledger/post", async (c) => {
  const data = z.object({ churchId: churchRef }).parse((await readBody(c)) ?? {});
  // Posting the ledger is recording a money movement, so it asks for the same
  // grant that recording a transaction asks for.
  const access = await requirePortalAccess(data.churchId, "finance.transactions", "write");
  const { postFinanceDocuments } = await import("@/features/finance/ledger.server");
  return c.json(await postFinanceDocuments(access.churchId));
});

financeApi.post("/quickbooks/export", async (c) => {
  const data = z
    .object({
      periodKey: z.string().regex(/^\d{4}-\d{2}$/, "Choose the month to export."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.reports", "write");
  const { exportQuickBooksPeriod } = await import("@/features/finance/ledger.server");
  return c.json(await exportQuickBooksPeriod(access.churchId, data.periodKey));
});

financeApi.post("/bir/identity", async (c) => {
  const data = z
    .object({
      registeredName: z.string().trim().min(1, "Enter the name BIR registered for this church."),
      tin: z.string().trim().min(1, "Enter the TIN."),
      rdoCode: z.string().trim().min(1, "Enter the RDO code."),
      exemptionBasis: z.string().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.reports", "write");
  const { saveBirIdentity } = await import("@/features/finance/ledger.server");
  return c.json(await saveBirIdentity(access.churchId, data));
});

financeApi.post("/bir/series", async (c) => {
  const data = z
    .object({
      documentKind: z.enum(["official-receipt", "sales-invoice", "cash-invoice", "acknowledgement-receipt"]),
      atpNo: z.string().default(""),
      prefix: z.string().trim().min(1, "A series needs a prefix."),
      nextNumber: z.number().int().min(1).default(1),
      padding: z.number().int().min(1).max(12).default(6),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.reports", "write");
  const { saveDocumentSeries } = await import("@/features/finance/ledger.server");
  return c.json(await saveDocumentSeries(access.churchId, data));
});

financeApi.post("/bir/tax-code", async (c) => {
  const data = z
    .object({
      code: z.string().trim().min(1, "Give the tax code a short code."),
      name: z.string().default(""),
      kind: z.enum(["vatable", "vat-exempt", "zero-rated", "income-tax-exempt"]),
      rateBp: z.number().int().min(0).max(10_000),
      birForm: z.string().optional(),
      effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date the rate takes effect."),
      source: z.string().trim().min(1, "Say where this rate came from."),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.reports", "write");
  const { saveTaxCode } = await import("@/features/finance/ledger.server");
  return c.json(await saveTaxCode(access.churchId, data));
});

financeApi.post("/bir/filing", async (c) => {
  const data = z
    .object({
      formCode: z.string().trim().min(1, "Choose the BIR form."),
      periodLabel: z.string().trim().min(1, "Choose the period."),
      status: z.enum(["open", "filed", "paid", "not-required"]),
      amountMinor: z.number().int().min(0).default(0),
      reference: z.string().optional(),
      // A generated form is not a filed return. These carry the evidence, and
      // `filingEvidenceError` in the ledger refuses to mark one filed without them.
      filedDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date it was filed as 2026-03-15.")
        .optional(),
      confirmationNo: z.string().trim().optional(),
      paymentReference: z.string().trim().optional(),
      reviewedBy: z.string().trim().optional(),
      approvedBy: z.string().trim().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "finance.reports", "write");
  const { saveFiling } = await import("@/features/finance/ledger.server");
  return c.json(await saveFiling(access.churchId, data));
});

financeApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
