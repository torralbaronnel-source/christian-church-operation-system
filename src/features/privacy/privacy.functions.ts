import { apiRequest } from "@/lib/api-client";
import type {
  AccessLogEntry,
  BreachResult,
  ConsentState,
  DataRequestEntry,
  MemberExport,
  PrivacyOfficer,
  PrivacyResult,
  RetentionReport,
} from "./privacy.server";

// Client-callable functions for the privacy suite, travelling to `ccos-api`.
//
// None of these decide anything: the church comes from the session, and the
// guard on the other side re-reads the grants before it answers.

type ChurchRef = { churchId?: string | null | undefined };

export const consentsForMemberFn = (input: { data: ChurchRef & { memberId: string } }) =>
  apiRequest<{ ok: true; data: ConsentState }>("/api/privacy/consent-state", {
    method: "POST",
    body: input.data,
  });

/** The signed-in person's own consents, found from the session and never a name typed in. */
export const myConsentFn = (input?: { data?: ChurchRef }) =>
  apiRequest<{ ok: true; data: { memberId: string | null; state: ConsentState } }>(
    "/api/privacy/my-consent",
    { method: "POST", body: input?.data ?? {} },
  );

export const recordConsentFn = (input: {
  data: ChurchRef & {
    memberId?: string | null;
    personId?: string | null;
    consentType: string;
    capturedVia?: string;
    granted?: boolean;
    allowDirectoryListing?: boolean;
    allowMediaRelease?: boolean;
    allowBroadcastSms?: boolean;
  };
}) =>
  apiRequest<PrivacyResult<{ id: string }>>("/api/privacy/consent", {
    method: "POST",
    body: input.data,
  });

export const exportMemberFn = (input: { data: ChurchRef & { memberId: string } }) =>
  apiRequest<PrivacyResult<MemberExport>>("/api/privacy/export", {
    method: "POST",
    body: input.data,
  });

export const submitDataRequestFn = (input: {
  data: ChurchRef & {
    memberId?: string | null;
    memberNo?: string | null;
    requestType: "correction" | "erasure";
    details?: string;
    reason?: string;
  };
}) =>
  apiRequest<PrivacyResult<{ id: string }>>("/api/privacy/requests", {
    method: "POST",
    body: input.data,
  });

export const dataRequestQueueFn = (input?: { data?: ChurchRef & { status?: string } }) =>
  apiRequest<{ ok: true; data: DataRequestEntry[] }>("/api/privacy/requests/list", {
    method: "POST",
    body: input?.data ?? {},
  });

export const decideDataRequestFn = (input: {
  data: ChurchRef & { requestId: string; status: "approved" | "rejected" | "completed"; decisionNote?: string };
}) =>
  apiRequest<PrivacyResult<{ status: string; erased: boolean }>>("/api/privacy/requests/decide", {
    method: "POST",
    body: input.data,
  });

export const accessLogFn = (input?: { data?: ChurchRef & { limit?: number } }) =>
  apiRequest<{ ok: true; data: AccessLogEntry[] }>("/api/privacy/access-log", {
    method: "POST",
    body: input?.data ?? {},
  });

export const runRetentionFn = (input?: { data?: ChurchRef }) =>
  apiRequest<{ ok: true; data: RetentionReport }>("/api/privacy/retention", {
    method: "POST",
    body: input?.data ?? {},
  });

export const privacyOfficerFn = (input?: { data?: ChurchRef }) =>
  apiRequest<{ ok: true; data: PrivacyOfficer }>("/api/privacy/officer", {
    method: "POST",
    body: input?.data ?? {},
  });

export const savePrivacyOfficerFn = (input: {
  data: ChurchRef & {
    dpoName?: string;
    dpoEmail?: string;
    dpoPhone?: string;
    privacyManualUrl?: string;
  };
}) =>
  apiRequest<PrivacyResult<PrivacyOfficer>>("/api/privacy/officer/save", {
    method: "POST",
    body: input.data,
  });

export const declareBreachFn = (input: { data: ChurchRef & { note: string } }) =>
  apiRequest<PrivacyResult<BreachResult>>("/api/privacy/breach", {
    method: "POST",
    body: input.data,
  });

/** The address to download a stored file from, valid for a quarter of an hour. */
export function secureFileHref(key: string, churchId?: string | null): string {
  const params = new URLSearchParams({ key });
  if (churchId) params.set("churchId", churchId);
  return `/api/privacy/file?${params.toString()}`;
}
