import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { memberStatuses } from "./membership-directory";
import {
  archiveMember,
  createMember,
  currentChurchName,
  findMemberByNo,
  getMember,
  listMembers,
  nextMemberNo,
  searchMembers,
  updateMember,
  type MembershipResult,
} from "./membership.server";
import type { MemberChange, MemberInput, MemberRecord } from "./membership-directory";

// Public (client-callable) server functions for the Church Membership module.
// They only validate input; the database work and the RBAC checks stay in
// membership.server.ts, so a hidden button can never bypass the rule.

const draftSchema = z.object({
  title: z.string().optional(),
  firstName: z.string().trim().min(1, "First name is required."),
  lastName: z.string().trim().min(1, "Last name is required."),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  socialMedia: z.string().trim().optional(),
  homeAddress: z.string().optional(),
  birthday: z.string().optional(),
  civilStatus: z.string().optional(),
  emergencyContact: z.string().optional(),
  emergencyPhone: z.string().optional(),
  householdName: z.string().optional(),
  familyRole: z.string().optional(),
  familyNotes: z.string().optional(),
  status: z.enum(memberStatuses).default("active"),
  firstVisitDate: z.string().optional(),
  salvationDate: z.string().optional(),
  waterBaptismDate: z.string().optional(),
  membershipClassDate: z.string().optional(),
  ministry: z.string().nullable().optional().transform((value) => value ?? null),
  servingTitle: z.string().optional(),
  pastoralNotes: z.string().optional(),
});

const listInput = z.object({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

export const listMembersFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => listInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord[]>> =>
    listMembers(data.churchId, data.role),
  );

export const nextMemberNoFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ churchId: z.string().optional() }).parse(data ?? {}))
  .handler(async ({ data }): Promise<string | null> => nextMemberNo(data.churchId));

export const currentChurchNameFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ churchId: z.string().optional() }).parse(data ?? {}))
  .handler(async ({ data }): Promise<string | null> => currentChurchName(data.churchId));

const createInput = draftSchema.extend({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

export const createMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> => {
    const { role, ...draft } = data;
    const input: MemberInput = { ...draft, actorRole: role };
    return createMember(input);
  });

const updateInput = z.object({
  id: z.string().min(1),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
  changes: draftSchema.partial(),
});

export const updateMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> =>
    updateMember(data.id, data.changes as MemberChange, data.role, data.churchId),
  );

export const archiveMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        role: z.string().default("church-admin"),
        churchId: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; warning?: string }> => {
    const result = await archiveMember(data.id, data.role, data.churchId);
    return result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error };
  });

export const getMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        role: z.string().default("church-admin"),
        churchId: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> =>
    getMember(data.id, data.role, data.churchId),
  );

//
// Check-in desk lookup: resolve a scanned permanent member number against the
// saved membership records. The desk calls this before the demo directory, so a
// real member's QR pass finds its person.
const lookupInput = z.object({ memberNo: z.string().min(1), churchId: z.string().optional() });

export const lookupMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => lookupInput.parse(data))
  .handler(async ({ data }): Promise<MemberRecord | null> => {
    const found = await findMemberByNo(data.memberNo, data.churchId);
    return found ?? null;
  });

// Check-in desk type-ahead, scoped to the active church.
const searchInput = z.object({
  query: z.string(),
  churchId: z.string().optional(),
  limit: z.number().int().min(1).max(20).default(6),
});

export const searchMembersFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => searchInput.parse(data))
  .handler(
    async ({ data }): Promise<{ source: "saved" | "empty"; members: MemberRecord[] }> =>
      searchMembers(data.query, data.churchId, data.limit),
  );

export const currentChurchNameOnlyFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<string | null> => currentChurchName(),
);

export const listChurchesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ id: string; name: string; slug: string }[]> => {
    const { listTenantChurches } = await import("@/lib/tenant.server");
    return listTenantChurches();
  },
);
