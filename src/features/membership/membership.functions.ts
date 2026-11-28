import { apiRequest } from "@/lib/api-client";
import type { MemberChange, MemberDraft, MemberRecord } from "./membership-directory";
import type { MembershipResult, AttendanceRecency, MemberAttendanceHistory } from "./membership.server";
import type { SharedScope } from "@/features/organization/shared-scope";

// Client-callable membership functions.
//
// They travel to the `ccos-api` worker now, so the app itself holds no
// membership endpoint. The exported names, argument shapes and return types are
// unchanged, so every screen calling them needed no edit. Tenancy and
// permissions are still decided inside `membership.server.ts` from the session
// cookie — the browser never names a church it is not signed in to.

/**
 * The shape a caller passes. `churchId` is written `| undefined` on purpose:
 * callers hand over `churchId: maybeUndefined` and the project compiles with
 * `exactOptionalPropertyTypes`, so the key must be allowed to carry undefined.
 * The worker schema still treats it as optional.
 */
type ChurchRef = { churchId?: string | undefined };

export const listMembersFn = (input: { data: ChurchRef & { role?: string } }) =>
  apiRequest<MembershipResult<MemberRecord[]>>("/api/membership/list", {
    method: "POST",
    body: input.data ?? {},
  });

/** One screenful of the directory: the rows, the total, and where they sit. */
export type MemberPageResult = {
  members: MemberRecord[];
  total: number;
  page: number;
  pageSize: number;
  counts: { total: number; active: number; newConverts: number; baptized: number };
  ministries: string[];
  duplicates: number;
  /** Which churches this page spans; one church unless its organization shares. */
  scope?: SharedScope;
};

export const listMembersPageFn = (input: {
  data: ChurchRef & {
    page?: number;
    pageSize?: number;
    query?: string;
    ministry?: string;
    view?: string;
    household?: string;
    ownChurchOnly?: boolean;
  };
}) =>
  apiRequest<MembershipResult<MemberPageResult>>("/api/membership/page", {
    method: "POST",
    body: input.data ?? {},
  });

export const renumberRollFn = (input: { data: ChurchRef }) =>
  apiRequest<MembershipResult<{ moved: { from: string; to: string }[] }>>(
    "/api/membership/renumber",
    { method: "POST", body: input.data ?? {} },
  );

/**
 * Move a daughter church's roll into this church.
 *
 * The server re-checks that this church is really the daughter's mother church,
 * so passing a church id here cannot move a stranger's roll.
 */
export const mergeDaughterRollFn = (input: { data: { churchId?: string | undefined; daughterChurchId: string } }) =>
  apiRequest<MembershipResult<{ moved: number; kept: number; changes: { from: string; to: string }[] }>>(
    "/api/membership/merge-roll",
    { method: "POST", body: input.data },
  );

/** The churches that record this one as their mother church. */
export const daughterChurchesFn = (input: { data: ChurchRef }) =>
  apiRequest<{ churchId: string; name: string; slug: string; members: number }[]>(
    "/api/membership/daughters",
    { method: "POST", body: input.data ?? {} },
  );

export const memberAttendanceFn = (input: { data: ChurchRef }) =>
  apiRequest<MembershipResult<AttendanceRecency>>("/api/membership/attendance-recency", {
    method: "POST",
    body: input.data ?? {},
  });

/** One person's own attendance, opened from their record. */
export const memberAttendanceHistoryFn = (input: {
  data: { id: string } & { churchId?: string | undefined };
}) =>
  apiRequest<MembershipResult<MemberAttendanceHistory>>("/api/membership/attendance-history", {
    method: "POST",
    body: input.data,
  });

export const nextMemberNoFn = (input: { data: ChurchRef }) =>
  apiRequest<string | null>("/api/membership/next-no", { method: "POST", body: input.data ?? {} });

export const currentChurchNameFn = (input: { data: ChurchRef }) =>
  apiRequest<string | null>("/api/membership/church-name", {
    method: "POST",
    body: input.data ?? {},
  });

export const createMemberFn = (input: { data: MemberDraft & ChurchRef & { role?: string } }) =>
  apiRequest<MembershipResult<MemberRecord>>("/api/membership/create", {
    method: "POST",
    body: input.data,
  });

export const updateMemberFn = (input: {
  data: { id: string; role?: string; changes: MemberChange } & ChurchRef;
}) =>
  apiRequest<MembershipResult<MemberRecord>>("/api/membership/update", {
    method: "POST",
    body: input.data,
  });

export const archiveMemberFn = (input: { data: { id: string; role?: string } & ChurchRef }) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/membership/archive", {
    method: "POST",
    body: input.data,
  });

export const getMemberFn = (input: { data: { id: string; role?: string } & ChurchRef }) =>
  apiRequest<MembershipResult<MemberRecord>>("/api/membership/get", {
    method: "POST",
    body: input.data,
  });

// The check-in desk's two lookups.
export const lookupMemberFn = (input: { data: { memberNo: string } & ChurchRef }) =>
  apiRequest<MemberRecord | null>("/api/membership/lookup", { method: "POST", body: input.data });

export const searchMembersFn = (input: {
  data: { query: string; limit?: number | undefined } & ChurchRef;
}) =>
  apiRequest<{ source: "saved" | "empty"; members: MemberRecord[] }>("/api/membership/search", {
    method: "POST",
    body: input.data,
  });

export const currentChurchNameOnlyFn = () =>
  apiRequest<string | null>("/api/membership/current-church-name", { method: "POST", body: {} });

// The church directory a signed-in person may switch between. No church id is
// sent: the worker lists only the churches the session already belongs to.
export const listChurchesFn = () =>
  apiRequest<{ id: string; name: string; slug: string }[]>("/api/membership/churches", {
    method: "POST",
    body: {},
  });

// The permanent QR pass, and the scan that reads one.
//
// A pass carries an opaque token, never the member number: the number is the
// church's own count, and three churches can hand "CCOS-2026-00001" to three
// different people. These calls live on this module because they are acts of
// the church office, guarded by the same portal session as the rest of it.

export type IssuedMemberPass = {
  ok: boolean;
  prompt?: string;
  tokenId?: string;
  payload?: string;
  memberNo?: string;
  error?: string;
};

export type MemberPassRecord = { id: string; status: string; createdAt: string; revokedAt?: string };

export type MemberScanResult = {
  /**
   * `visitor` is a real card from another church: the person is received as a
   * guest, so the desk can mark them present without them joining this roll.
   */
  kind: "matched" | "visitor" | "unknown" | "revoked" | "not_a_member";
  message: string;
  match?: { memberId: string; memberNo: string; name: string; ministry?: string | undefined };
};

export const issueMemberPassFn = (input: {
  data: { id: string; role?: string } & ChurchRef;
}) =>
  apiRequest<IssuedMemberPass>("/api/membership/qr/issue", { method: "POST", body: input.data });

export const memberPassListFn = (input: { data: { id: string; role?: string } & ChurchRef }) =>
  apiRequest<{ ok: boolean; codes: MemberPassRecord[] }>("/api/membership/qr/list", {
    method: "POST",
    body: input.data,
  });

export const scanMemberPassFn = (input: { data: { raw: string } & ChurchRef }) =>
  apiRequest<MemberScanResult>("/api/membership/scan", { method: "POST", body: input.data });

export type { MemberChange };
