import { apiRequest } from "@/lib/api-client";
import type { LedgerView } from "./ledger-directory";
import type { FinanceSnapshot, GivingStatement, LedgerHistoryEntry } from "./finance-directory";

// Client-callable finance functions.
//
// They travel to the `ccos-api` worker now, so the app itself holds no finance
// endpoint. The exported names, argument shapes and return types are unchanged,
// so every screen calling them needed no edit. Tenancy and the per-area finance
// permissions are still decided inside `finance.server.ts` from the session
// cookie — the browser never names a church it is not signed in to.

/** `churchId` is `| undefined` on purpose: callers pass `churchId ?? null`. */
type ChurchRef = { churchId?: string | null | undefined };

type Wrapped<T> = { data: T };

export const loadFinanceFn = (input: Wrapped<ChurchRef>) =>
  apiRequest<FinanceSnapshot>("/api/finance/load", { method: "POST", body: input.data ?? {} });

export const createBatchFn = (input: Wrapped<{ churchId?: string | null }> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/batch/create", {
    method: "POST",
    body: input.data,
  });

export const lockBatchFn = (input: Wrapped<{ id: string } & ChurchRef>) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/batch/lock", {
    method: "POST",
    body: input.data,
  });

export const createDonationFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/donation/create", {
    method: "POST",
    body: input.data,
  });

export const createExpenseFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/create", {
    method: "POST",
    body: input.data,
  });

/**
 * File the paper behind an expense and get back its stored address.
 *
 * The bytes travel as base64 inside the JSON body, the same way an event cover
 * and a church brand asset already do, because the worker has no multipart
 * parser. The address it returns is what the expense form saves.
 */
export const uploadReceiptFn = (input: {
  data: { fileName: string; contentType: string; dataBase64: string; churchId?: string | null };
}) =>
  apiRequest<{ ok: boolean; url: string; key: string }>("/api/finance/receipt", {
    method: "POST",
    body: input.data,
  });

export const approveExpenseFn = (input: Wrapped<{ id: string; approver: string } & ChurchRef>) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/approve", {
    method: "POST",
    body: input.data,
  });

export const secondApprovalFn = (input: Wrapped<{ id: string; approver: string } & ChurchRef>) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/second-approval", {
    method: "POST",
    body: input.data,
  });

export const rejectExpenseFn = (
  input: Wrapped<{ id: string; approver: string; reason: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/reject", {
    method: "POST",
    body: input.data,
  });

export const disburseExpenseFn = (input: Wrapped<{ id: string } & ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/disburse", {
    method: "POST",
    body: input.data,
  });

export const voidExpenseFn = (input: Wrapped<{ id: string; reason: string } & ChurchRef>) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/expense/void", {
    method: "POST",
    body: input.data,
  });

export const createAccountFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/account/create", {
    method: "POST",
    body: input.data,
  });

export const createBudgetFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/budget/create", {
    method: "POST",
    body: input.data,
  });

/* ------------------------------------------------------------ member giving */

export const createGivingFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/giving/create", {
    method: "POST",
    body: input.data,
  });

export const searchGivingMembersFn = (input: { data: { query: string; limit?: number } & ChurchRef }) =>
  apiRequest<{ id: string; label: string; email?: string }[]>("/api/finance/giving/members", {
    method: "POST",
    body: input.data,
  });

export const givingStatementFn = (input: { data: { memberId: string; year: number } & ChurchRef }) =>
  apiRequest<{ ok: true; data: GivingStatement } | { ok: false; error: string }>(
    "/api/finance/giving/statement",
    { method: "POST", body: input.data },
  );

export const transferAccountsFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/transfer", {
    method: "POST",
    body: input.data,
  });

export const recordCollectionFn = (
  input: Wrapped<{ id: string; bagNo: string; headUsher: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/cash/collection", {
    method: "POST",
    body: input.data,
  });

export const recordHandoverFn = (
  input: Wrapped<{ id: string; handedBy: string; receivedBy: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/cash/handover", {
    method: "POST",
    body: input.data,
  });

export const recordDepositFn = (
  input: Wrapped<{ id: string; amount: string; reference: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/cash/deposit", {
    method: "POST",
    body: input.data,
  });

/* ── the accounting core: ledger, BIR and the QuickBooks hand-off ───────── */

export type LedgerReply = { ok: true; data: LedgerView; warning?: string } | { ok: false; error: string };

export const loadLedgerFn = (input: Wrapped<{ year?: number; throughMonth?: number } & ChurchRef>) =>
  apiRequest<LedgerReply>("/api/finance/ledger/load", { method: "POST", body: input.data });

/** Posts every existing record that has no journal entry yet. Safe to repeat. */
export const postLedgerFn = (input: Wrapped<ChurchRef>) =>
  apiRequest<{ ok: true; data: { posted: number; alreadyPosted: number; skipped: { source: string; reason: string }[] }; warning?: string } | { ok: false; error: string }>(
    "/api/finance/ledger/post",
    { method: "POST", body: input.data },
  );

export const exportQuickBooksFn = (input: Wrapped<{ periodKey: string } & ChurchRef>) =>
  apiRequest<
    | { ok: true; data: { batchId: string; periodKey: string; status: string; entryCount: number; totalDebitMinor: number; totalCreditMinor: number; payload: unknown[] }; warning?: string }
    | { ok: false; error: string }
  >("/api/finance/quickbooks/export", { method: "POST", body: input.data });

export const saveBirIdentityFn = (
  input: Wrapped<{ registeredName: string; tin: string; rdoCode: string; exemptionBasis?: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/finance/bir/identity", {
    method: "POST",
    body: input.data,
  });

export const saveDocumentSeriesFn = (
  input: Wrapped<{ documentKind: string; atpNo: string; prefix: string; nextNumber: number; padding: number } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/finance/bir/series", {
    method: "POST",
    body: input.data,
  });

export const saveTaxCodeFn = (
  input: Wrapped<{ code: string; name: string; kind: string; rateBp: number; birForm?: string; effectiveFrom: string; source: string } & ChurchRef>,
) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/finance/bir/tax-code", {
    method: "POST",
    body: input.data,
  });

export const saveFilingFn = (
  input: Wrapped<
    {
      formCode: string;
      periodLabel: string;
      status: string;
      amountMinor: number;
      reference?: string;
      filedDate?: string;
      confirmationNo?: string;
      paymentReference?: string;
      reviewedBy?: string;
      approvedBy?: string;
    } & ChurchRef
  >,
) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/finance/bir/filing", {
    method: "POST",
    body: input.data,
  });

/**
 * One entry's history, for the drawer.
 *
 * Asked for only when a drawer is opened, so the finance page itself pays
 * nothing for it.
 */
export const loadLedgerHistoryFn = (input: Wrapped<{ churchId?: string | null; reference: string }>) =>
  apiRequest<{ entries: LedgerHistoryEntry[] }>("/api/finance/ledger/history", {
    method: "POST",
    body: input.data,
  });
