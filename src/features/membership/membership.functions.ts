import { apiRequest } from "@/lib/api-client";
import type { MemberChange, MemberDraft, MemberRecord } from "./membership-directory";
import type { MembershipResult, AttendanceRecency } from "./membership.server";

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

export const memberAttendanceFn = (input: { data: ChurchRef }) =>
  apiRequest<MembershipResult<AttendanceRecency>>("/api/membership/attendance-recency", {
    method: "POST",
    body: input.data ?? {},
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

export type { MemberChange };
