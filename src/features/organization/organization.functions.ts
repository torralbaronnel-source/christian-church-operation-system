import { apiRequest } from "@/lib/api-client";
import type { ChurchRelationshipType, OrgLevel } from "./organization-directory";
import type {
  ChurchPlacementRow,
  ChurchRelationshipView,
  OrganizationalSeatView,
  RegionWithDistricts,
  StaffReach,
} from "./organization.server";

// Client-callable calls for the console's Organization section, travelling to
// `ccos-api`.
//
// Every one of these is refused without a platform staff session, which is a
// cookie separate from a church sign-in — so grouping the churches is a platform
// job, never something a church's own portal can do.

export type HierarchyPayload = {
  regions: RegionWithDistricts[];
  churches: ChurchPlacementRow[];
};

export const loadHierarchyFn = () =>
  apiRequest<HierarchyPayload>("/api/platform/organization/hierarchy", {
    method: "POST",
    body: {},
  });

export const createRegionFn = (input: {
  name: string;
  description?: string | null;
  countryCode?: string | null;
}) =>
  apiRequest<{ id: string; name: string }>("/api/platform/organization/region/create", {
    method: "POST",
    body: input,
  });

export const createDistrictFn = (input: {
  regionId: string;
  name: string;
  description?: string | null;
}) =>
  apiRequest<{ id: string; name: string }>("/api/platform/organization/district/create", {
    method: "POST",
    body: input,
  });

/** Move a church into a district, or pass null to clear its district. */
export const placeChurchFn = (input: { churchId: string; districtId: string | null }) =>
  apiRequest<{ churchId: string; districtId: string | null }>(
    "/api/platform/organization/church/place",
    { method: "POST", body: input },
  );

export const loadRelationshipsFn = () =>
  apiRequest<ChurchRelationshipView[]>("/api/platform/organization/relationships", {
    method: "POST",
    body: {},
  });

export const createRelationshipFn = (input: {
  parentChurchId: string;
  childChurchId: string;
  type: ChurchRelationshipType;
  notes?: string | null;
}) =>
  apiRequest<{ id: string }>("/api/platform/organization/relationship/create", {
    method: "POST",
    body: input,
  });

export const endRelationshipFn = (input: { id: string }) =>
  apiRequest<{ id: string }>("/api/platform/organization/relationship/end", {
    method: "POST",
    body: input,
  });

export const loadSeatsFn = () =>
  apiRequest<OrganizationalSeatView[]>("/api/platform/organization/seats", {
    method: "POST",
    body: {},
  });

export const saveSeatFn = (input: {
  staffId: string;
  level: OrgLevel;
  regionId?: string | null;
  districtId?: string | null;
  churchId?: string | null;
  title?: string | null;
}) =>
  apiRequest<{ id: string }>("/api/platform/organization/seat/save", {
    method: "POST",
    body: input,
  });

export const revokeSeatFn = (input: { id: string }) =>
  apiRequest<{ id: string }>("/api/platform/organization/seat/revoke", {
    method: "POST",
    body: input,
  });

export const loadReachFn = () =>
  apiRequest<StaffReach>("/api/platform/organization/reach", { method: "POST", body: {} });
