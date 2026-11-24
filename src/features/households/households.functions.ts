import { apiRequest } from "@/lib/api-client";
import type { HouseholdChange, HouseholdDraft, HouseholdRecord } from "./households-directory";
import type { HouseholdsResult } from "./households.server";

// Client-callable Household / Family Unit functions.
//
// They travel to the `ccos-api` worker now. Names, argument shapes and return
// types are unchanged, so the families panel needed no edit; the tenant scoping
// and the permissions still live in `households.server.ts`.
//
// `churchId` is written `| undefined` because callers hand over a possibly
// undefined value and the project compiles with `exactOptionalPropertyTypes`.
type ChurchRef = { churchId?: string | undefined };

export const listHouseholdsFn = (input: { data: ChurchRef }) =>
  apiRequest<HouseholdRecord[]>("/api/households/list", { method: "POST", body: input.data ?? {} });

export const householdForMemberFn = (input: { data: { memberId: string } & ChurchRef }) =>
  apiRequest<HouseholdRecord | null>("/api/households/for-member", {
    method: "POST",
    body: input.data,
  });

export const createHouseholdFn = (input: { data: { draft: HouseholdDraft } & ChurchRef }) =>
  apiRequest<HouseholdsResult<HouseholdRecord>>("/api/households/create", {
    method: "POST",
    body: input.data,
  });

export const updateHouseholdFn = (input: {
  data: { id: string; changes: HouseholdChange } & ChurchRef;
}) =>
  apiRequest<HouseholdsResult<HouseholdRecord>>("/api/households/update", {
    method: "POST",
    body: input.data,
  });

export const deleteHouseholdFn = (input: { data: { id: string } & ChurchRef }) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/households/delete", {
    method: "POST",
    body: input.data,
  });

export const syncHouseholdsFn = (input: { data: ChurchRef }) =>
  apiRequest<HouseholdsResult<{ created: number; linked: number }>>("/api/households/sync", {
    method: "POST",
    body: input.data ?? {},
  });

export const assignMemberToHouseholdFn = (input: {
  data: {
    memberId: string;
    householdId: string | null;
    role?: string | null | undefined;
  } & ChurchRef;
}) =>
  apiRequest<HouseholdsResult<HouseholdRecord | null>>("/api/households/assign-member", {
    method: "POST",
    body: input.data,
  });
