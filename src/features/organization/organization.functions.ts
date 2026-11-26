import { apiRequest } from "@/lib/api-client";
import { createChurchFn } from "@/lib/churches.functions";
import { normalizeSlug } from "@/lib/church-directory";
import type { ChurchRelationshipType, OrgLevel, PlaceStatus } from "./organization-directory";
import type {
  ChurchPlacementRow,
  ChurchRelationshipView,
  OrganizationalSeatView,
  PlaceHistoryEntry,
  PlaceStatusResult,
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

/**
 * Register a new church *inside* the district it is being viewed in.
 *
 * The district is inherited from the workspace, so nobody picks the parent again.
 * If the church is created but cannot be placed, the church still exists and is
 * listed under "In no district yet" — the message says exactly that rather than
 * pretending the whole action failed.
 */
export const registerChurchInDistrictFn = async (input: {
  districtId: string;
  name: string;
  slug: string;
  admin?: { fullName: string; email: string; title?: string } | undefined;
}): Promise<{ churchId: string; placed: boolean }> => {
  const created = await createChurchFn({
    data: {
      name: input.name,
      slug: normalizeSlug(input.slug || input.name),
      enabledModules: [],
      ...(input.admin ? { admin: input.admin } : {}),
    },
  });
  if (!created.ok) throw new Error(created.error);

  try {
    await placeChurchFn({ churchId: created.church.id, districtId: input.districtId });
    return { churchId: created.church.id, placed: true };
  } catch {
    return { churchId: created.church.id, placed: false };
  }
};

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

/**
 * Archive or restore a region or district. Nothing is deleted — the place keeps its
 * id, so it can be brought back with the same churches still inside.
 */
export const setPlaceStatusFn = (input: {
  id: string;
  level: "region" | "district";
  status: PlaceStatus;
}) =>
  apiRequest<PlaceStatusResult>("/api/platform/organization/place/status", {
    method: "POST",
    body: input,
  });

/** What has happened to one place, newest first. */
export const loadPlaceHistoryFn = (input: { id: string }) =>
  apiRequest<PlaceHistoryEntry[]>("/api/platform/organization/place/history", {
    method: "POST",
    body: input,
  });
