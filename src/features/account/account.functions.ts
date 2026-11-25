import { apiRequest } from "@/lib/api-client";
import type { AccountDraft, AccountPass, AccountProfile, DutyStatus } from "./account-directory";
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

/** Send the chosen photo as base64; the server decides the type from its bytes. */
export const uploadAccountAvatarFn = (input: {
  data: { fileName: string; contentType: string; dataBase64: string };
}) =>
  apiRequest<AccountResult<AccountProfile>>("/api/account/avatar/upload", {
    method: "POST",
    body: input.data,
  });

/** Remove the photo and fall back to initials. */
export const removeAccountAvatarFn = () =>
  apiRequest<AccountResult<AccountProfile>>("/api/account/avatar/remove", {
    method: "POST",
    body: {},
  });

/** Set the signed-in person's own presence; the answer is the fresh profile. */
export const setDutyStatusFn = (input: { data: { status: DutyStatus } }) =>
  apiRequest<AccountResult<AccountProfile>>("/api/account/duty-status", {
    method: "POST",
    body: input.data,
  });

/** The person's own church pass, or null when no member record is linked. */
export const getAccountPassFn = () =>
  apiRequest<AccountPass | null>("/api/account/pass", { method: "POST", body: {} });
