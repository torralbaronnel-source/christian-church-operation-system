import { apiRequest } from "@/lib/api-client";
import type { AuditEntry } from "./audit-directory";

// Client-callable wrapers for the audit trail, travelling to `ccos-api`.
//
// Read-only by design. The console sees every church, a signed-in user sees
// only their own — the worker decides which from the two session cookies.

type ChurchRef = { churchId?: string | null | undefined };

export const listAuditEntriesFn = (input?: { data?: ChurchRef }) =>
  apiRequest<AuditEntry[]>("/api/account/audit", { method: "POST", body: input?.data ?? {} });

export const listEntityAuditFn = (input: {
  data: { entityId: string; churchId?: string | null };
}) => apiRequest<AuditEntry[]>("/api/account/audit-entity", { method: "POST", body: input.data });
