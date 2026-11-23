import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  assignMemberToHousehold,
  createHousehold,
  deleteHousehold,
  householdForMember,
  listHouseholds,
  syncHouseholdsFromMembers,
  updateHousehold,
  type HouseholdsResult,
} from "./households.server";
import type { HouseholdChange, HouseholdRecord } from "./households-directory";

// Client-callable server functions for Household / Family Units.
// They only validate the shape of the input; the tenant scoping and the
// permissions live in households.server.ts and in the shared portal guard, so a
// hidden button can never link two churches' records.

const churchInput = z.object({ churchId: z.string().optional() });

const draftSchema = z.object({
  familyName: z.string().trim().min(1, "Family name is required."),
  address: z.string().optional(),
  notes: z.string().optional(),
  headMemberId: z.string().optional(),
});

export const listHouseholdsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<HouseholdRecord[]> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return listHouseholds(access.churchId);
  });

export const householdForMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ memberId: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }): Promise<HouseholdRecord | null> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return (await householdForMember(data.memberId, access.churchId)) ?? null;
  });

export const createHouseholdFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ draft: draftSchema }).parse(data),
  )
  .handler(async ({ data }): Promise<HouseholdsResult<HouseholdRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return createHousehold(data.draft, access.churchId);
  });

export const updateHouseholdFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ id: z.string().min(1), changes: draftSchema.partial() }).parse(data),
  )
  .handler(async ({ data }): Promise<HouseholdsResult<HouseholdRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return updateHousehold(data.id, data.changes as HouseholdChange, access.churchId);
  });

export const deleteHouseholdFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ id: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; warning?: string }> => {
    const access = await requirePortalAccess(data.churchId, "membership", "delete");
    const result = await deleteHousehold(data.id, access.churchId);
    return result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error };
  });

export const syncHouseholdsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(
    async ({ data }): Promise<HouseholdsResult<{ created: number; linked: number }>> => {
      const access = await requirePortalAccess(data.churchId, "membership", "write");
      return syncHouseholdsFromMembers(access.churchId);
    },
  );

export const assignMemberToHouseholdFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput
      .extend({
        memberId: z.string().min(1),
        householdId: z.string().nullable(),
        role: z.string().nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<HouseholdsResult<HouseholdRecord | null>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return assignMemberToHousehold(data.memberId, data.householdId, data.role ?? null, access.churchId);
  });
