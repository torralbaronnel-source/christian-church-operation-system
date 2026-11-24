import { apiRequest } from "@/lib/api-client";
import type { AccountDraft, AccountProfile } from "./account-directory";
import type { AccountResult } from "./account.server";
import type { AuditEntry } from "@/features/audit-log/audit-directory";

// Client-callable account, audit and developer-console functions, travelling to
// `ccos-api`. Same names and shapes as before, so no screen changed.

type ChurchRef = { churchId?: string | null | undefined };

export const getAccountProfileFn = (input?: { data?: ChurchRef }) =>
  apiRequest<AccountProfile>("/api/account/read", { method: "POST", body: input?.data ?? {} });

export const saveAccountProfileFn = (input: { data: AccountDraft & ChurchRef }) =>
  apiRequest<AccountResult<AccountProfile>>("/api/account/save", {
    method: "POST",
    body: input.data,
  });

export const listAuditEntriesFn = (input?: { data?: ChurchRef }) =>
  apiRequest<AuditEntry[]>("/api/account/audit", { method: "POST", body: input?.data ?? {} });

export const listEntityAuditFn = (input: {
  data: { entityId: string; churchId?: string | null };
}) => apiRequest<AuditEntry[]>("/api/account/audit-entity", { method: "POST", body: input.data });
