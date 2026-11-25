import { apiRequest } from "@/lib/api-client";
import type { PortalRequestRecord } from "./portal-requests-directory";
import type { PortalSubmissionInput } from "./portal-requests.server";

// Client-callable functions for church portal requests.
//
// Two audiences, one file: the public `/get-started` form (which may call only
// the submit endpoint) and the developer console (which lists, reviews, approves
// and declines). Every console call is refused by the API without a platform
// staff session, so nothing here decides who is allowed to do what.

export type PortalSubmissionOutcome =
  | { ok: true; request: PortalRequestRecord; mailed: boolean; note?: string }
  | { ok: false; error: string };

/** Send an application from the public form. */
export const submitPortalRequestFn = (input: {
  data: PortalSubmissionInput;
}): Promise<PortalSubmissionOutcome> =>
  apiRequest<PortalSubmissionOutcome>("/api/public/portal-requests", {
    method: "POST",
    body: input.data,
  });

/** Every application, newest first. */
export const listPortalRequestsFn = () =>
  apiRequest<PortalRequestRecord[]>("/api/platform/portal-requests/list", {
    method: "POST",
    body: {},
  });

/** One application, with the review trail it carries. */
export const portalRequestDetailFn = (input: { data: { id: string } }) =>
  apiRequest<PortalRequestRecord | null>("/api/platform/portal-requests/detail", {
    method: "POST",
    body: input.data,
  });

/** Move an application between the waiting states and save the operator's notes. */
export const reviewPortalRequestFn = (input: {
  data: { id: string; status?: "pending" | "under_review" | "approved"; reviewerNotes?: string | null };
}) =>
  apiRequest<
    { ok: true; request: PortalRequestRecord; warning?: string } | { ok: false; error: string }
  >("/api/platform/portal-requests/review", { method: "POST", body: input.data });

/** Approve and launch the tenant: one click, everything created. */
export const approvePortalRequestFn = (input: {
  data: { id: string; reviewerNotes?: string | null; sendWelcomeEmail?: boolean };
}) =>
  apiRequest<
    | {
        ok: true;
        request: PortalRequestRecord;
        church: { id: string; name: string; slug: string };
        warning?: string;
      }
    | { ok: false; error: string }
  >("/api/platform/portal-requests/approve", { method: "POST", body: input.data });

/** Decline an application, keeping the reason and optionally mailing it. */
export const rejectPortalRequestFn = (input: {
  data: { id: string; reason: string; notify: boolean };
}) =>
  apiRequest<
    { ok: true; request: PortalRequestRecord; warning?: string } | { ok: false; error: string }
  >("/api/platform/portal-requests/reject", { method: "POST", body: input.data });
