import { apiRequest } from "@/lib/api-client";
import { createChurchFn } from "@/lib/churches.functions";
import { normalizeSlug } from "@/lib/church-directory";
import type { ChurchRelationshipType, GovernanceModel, OrgLevel, PlaceStatus } from "./organization-directory";
import type {
  ChurchPlacementRow,
  ChurchRelationshipView,
  OrganizationalSeatView,
  PlaceHistoryEntry,
  PlaceStatusResult,
  PolicyHistoryEntry,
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

/**
 * Register many churches in one district from a parsed spreadsheet.
 *
 * Each row is created through the same call a single registration uses, so a
 * bulk import can never bypass a rule the form enforces — a reserved address or
 * a taken slug is refused per row and reported back with its line number. Rows
 * that succeed stay created even when a later row fails, because the churches are
 * already real tenants by then; the report says exactly which line and why.
 */
export const importChurchesFn = async (input: {
  districtId: string;
  rows: readonly { line: number; name: string; address: string }[];
}): Promise<{ created: string[]; failed: { line: number; name: string; reason: string }[] }> => {
  const created: string[] = [];
  const failed: { line: number; name: string; reason: string }[] = [];
  for (const row of input.rows) {
    try {
      const result = await registerChurchInDistrictFn({
        districtId: input.districtId,
        name: row.name,
        slug: row.address,
      });
      // A church created but not placed is still created, so it counts; the reload
      // after the import shows it under "In no district yet" rather than losing it.
      created.push(result.churchId);
    } catch (failure) {
      failed.push({
        line: row.line,
        name: row.name,
        reason: failure instanceof Error ? failure.message : "could not be created",
      });
    }
  }
  return { created, failed };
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

// ---------------------------------------------------------------------------
// Organizations: who owns a church's records, and which governance model applies.
// ---------------------------------------------------------------------------

export type OrganizationView = {
  id: string;
  name: string;
  slug: string;
  governance: string;
  description: string | null;
  countryCode: string | null;
  status: string;
  headquartersChurchId: string | null;
  headquartersName: string | null;
  churchCount: number;
  memberCount: number;
};

export type OrganizationChurchRow = {
  churchId: string;
  name: string;
  slug: string;
  status: string;
  districtName: string | null;
  regionName: string | null;
  memberCount: number;
  isHeadquarters: boolean;
};

export const loadOrganizationsFn = () =>
  apiRequest<OrganizationView[]>("/api/platform/organization/organizations", {
    method: "POST",
    body: {},
  });

export const loadOrganizationChurchesFn = (input: { organizationId: string }) =>
  apiRequest<OrganizationChurchRow[]>("/api/platform/organization/organization/churches", {
    method: "POST",
    body: input,
  });

export const createOrganizationFn = (input: {
  name: string;
  slug: string;
  governance?: string;
  description?: string | null;
  countryCode?: string | null;
}) =>
  apiRequest<{ id: string; name: string; slug: string; governance: string }>(
    "/api/platform/organization/organization/create",
    { method: "POST", body: input },
  );

export const organizeChurchFn = (input: { churchId: string; organizationId: string | null }) =>
  apiRequest<{ churchId: string; organizationId: string | null }>(
    "/api/platform/organization/church/organize",
    { method: "POST", body: input },
  );

export const setHeadquartersFn = (input: { organizationId: string; churchId: string | null }) =>
  apiRequest<{ organizationId: string; headquartersChurchId: string | null }>(
    "/api/platform/organization/headquarters",
    { method: "POST", body: input },
  );

/** Rename an organization or change its model. The slug is not editable. */
export const updateOrganizationFn = (input: {
  organizationId: string;
  name?: string;
  governance?: string;
  description?: string | null;
}) =>
  apiRequest<{ id: string; name: string; governance: string }>(
    "/api/platform/organization/organization/update",
    { method: "POST", body: input },
  );

/**
 * Link many churches into one organization in a single call.
 *
 * Answers with how many were linked, how many were already inside it, and which
 * churches left another organization — so the console can say what changed hands.
 */
export const organizeChurchesBulkFn = (input: {
  churchIds: string[];
  organizationId: string | null;
}) =>
  apiRequest<{
    linked: number;
    alreadyHere: number;
    movedFrom: { churchId: string; name: string; fromOrganizationId: string | null }[];
  }>("/api/platform/organization/church/organize/bulk", { method: "POST", body: input });

/**
 * Hand a colleague a seat that reaches no further than your own.
 *
 * The server re-reads which churches the place covers before it writes, so a
 * district seat cannot come to mean another organization's branches by the form
 * having been opened a day earlier.
 */
export const delegateSeatFn = (input: {
  targetStaffId: string;
  level: "church" | "district";
  placeId: string;
  title?: string | null;
}) =>
  apiRequest<{ id: string; placeName: string; churchCount: number }>(
    "/api/platform/organization/delegation",
    { method: "POST", body: input },
  );

// ---------------------------------------------------------------------------
// Policies: the rules an organization sets for the units beneath it.
// ---------------------------------------------------------------------------

export type ResolvedPolicyView = {
  key: string;
  label: string;
  description: string;
  parentState: string | null;
  localState: string | null;
  effective: string;
  effectiveLabel: string;
  decidedBy: string;
  overruled: boolean;
  note: string;
};

export type PoliciesPayload = {
  governance: string;
  editable: boolean;
  editableReason: string | null;
  policies: ResolvedPolicyView[];
};

/** How each rule binds one unit right now, resolved by the server. */
export const loadPoliciesFn = (input: {
  organizationId: string;
  churchId?: string | null;
}) =>
  apiRequest<PoliciesPayload>("/api/platform/organization/policies", {
    method: "POST",
    body: input,
  });

/** Set one rule. The change is versioned and audited by the server. */
export const savePolicyFn = (input: {
  organizationId: string;
  churchId?: string | null;
  policyKey: string;
  state: string;
  note?: string | null;
}) =>
  apiRequest<{ ok: true; key: string; fromState: string | null; toState: string }>(
    "/api/platform/organization/policy/save",
    { method: "POST", body: input },
  );

export const loadPolicyHistoryFn = (input: {
  organizationId: string;
  churchId?: string | null;
}) =>
  apiRequest<PolicyHistoryEntry[]>("/api/platform/organization/policy/history", {
    method: "POST",
    body: input,
  });