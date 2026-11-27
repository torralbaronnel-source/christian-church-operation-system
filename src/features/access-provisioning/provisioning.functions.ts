import { apiRequest } from "@/lib/api-client";
import type { CredentialSlip } from "./credential-directory";
import type { ProvisionResult, UnlinkedMember } from "./provisioning.server";

// Client-callable functions for the credential handover engine, travelling to
// `ccos-api`. The browser only ever posts what the admin typed: the password it
// sends is either the one on the dialog or nothing at all, and the worker
// generates its own when nothing arrives.

type ChurchRef = { churchId?: string | undefined };

export const listUnlinkedMembersFn = (input: { churchId: string; query?: string }) =>
  apiRequest<UnlinkedMember[]>(
    `/api/churches/${encodeURIComponent(input.churchId)}/access/unlinked-members`,
    { method: "POST", body: { query: input.query ?? "" } },
  );

export const provisionMemberAccessFn = (input: {
  churchId: string;
  memberId: string;
  email?: string | null;
  password?: string | null;
  roleSlug?: string | null;
  title?: string | null;
}) =>
  apiRequest<ProvisionResult>(
    `/api/churches/${encodeURIComponent(input.churchId)}/access/provision-member`,
    {
      method: "POST",
      body: {
        memberId: input.memberId,
        email: input.email ?? null,
        password: input.password ?? null,
        roleSlug: input.roleSlug ?? null,
        title: input.title ?? null,
      },
    },
  );

export const resetPersonPasswordFn = (input: {
  churchId: string;
  personId: string;
  customPassword?: string | null;
}) =>
  apiRequest<CredentialSlip>(
    `/api/churches/${encodeURIComponent(input.churchId)}/access/people/${encodeURIComponent(input.personId)}/reset-password`,
    { method: "POST", body: { customPassword: input.customPassword ?? null } },
  );

export const changePortalAccessFn = (input: {
  churchId: string;
  personId: string;
  action: "disable" | "enable" | "remove";
  reason?: string | null;
}) =>
  apiRequest<{ ok: true; message: string; action: string }>(
    `/api/churches/${encodeURIComponent(input.churchId)}/access/people/${encodeURIComponent(input.personId)}/portal-access`,
    { method: "POST", body: { action: input.action, reason: input.reason ?? null } },
  );

export const changeOwnPasswordFn = (input: {
  currentPassword: string;
  newPassword: string;
  signOutOthers?: boolean;
}) =>
  apiRequest<{ message: string; revokedSessionsCount: number; notified: boolean }>(
    "/api/account/change-password",
    {
      method: "POST",
      body: {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        signOutOthers: input.signOutOthers !== false,
      },
    },
  );

/** Kept for the dialog's church reference typing, unused elsewhere. */
export type AccessChurchRef = ChurchRef;
