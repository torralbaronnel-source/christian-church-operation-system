import { apiRequest } from "@/lib/api-client";
import type { FinanceSnapshot, GivingStatement } from "./finance-directory";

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

export const saveAssignmentFn = (input: Wrapped<ChurchRef> & { data: unknown }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/finance/assignment/save", {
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
