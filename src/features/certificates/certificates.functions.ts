import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  createMilestone,
  deleteMilestone,
  issueCertificate,
  listMilestones,
  milestonesForMember,
  type CertificatesResult,
  type MilestoneWithMember,
} from "./certificates.server";
import type { MilestoneRecord } from "./certificates-directory";
import { normalizeMilestoneKind } from "./certificates-directory";

// Client-callable server functions for spiritual milestones and certificates.
// They validate the shape of the input only; the tenant scoping, the journey
// rules and the permissions live in certificates.server.ts and the shared
// portal guard, so a hidden button can never reach another church's records.

const churchInput = z.object({ churchId: z.string().optional() });

const draftSchema = z.object({
  kind: z.string().min(1, "Choose the milestone."),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date this happened."),
  officiant: z.string().optional(),
  location: z.string().optional(),
  witness: z.string().optional(),
  notes: z.string().optional(),
});

export const listMilestonesFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<MilestoneWithMember[]> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return listMilestones(access.churchId);
  });

export const milestonesForMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ memberId: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<MilestoneRecord[]> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return milestonesForMember(data.memberId, access.churchId);
  });

export const createMilestoneFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ memberId: z.string().min(1), draft: draftSchema }).parse(data))
  .handler(async ({ data }): Promise<CertificatesResult<MilestoneRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return createMilestone(
      data.memberId,
      { ...data.draft, kind: normalizeMilestoneKind(data.draft.kind) },
      access.churchId,
    );
  });

export const issueCertificateFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<CertificatesResult<MilestoneRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return issueCertificate(data.id, access.churchId);
  });

export const deleteMilestoneFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; warning?: string }> => {
    const access = await requirePortalAccess(data.churchId, "membership", "delete");
    const result = await deleteMilestone(data.id, access.churchId);
    return result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error };
  });
