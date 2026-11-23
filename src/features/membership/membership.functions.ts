import { requirePortalAccess, requestIdentity } from "@/lib/auth-session.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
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
  memberAttendanceRecency,
  nextMemberNo,
  searchMembers,
  updateMember,
  type MembershipResult,
  type AttendanceRecency,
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

async function notesAllowed(churchId: string) {
  const identity = await requestIdentity();
  return identity.developer || Boolean(identity.session && (await effectivePersonAccess(churchId, identity.session.person.id, "membership.pastoral-notes", "read")).allowed);
}
async function redactResult<T extends MemberRecord | MemberRecord[]>(result: MembershipResult<T>, churchId: string): Promise<MembershipResult<T>> {
  if (!result.ok || await notesAllowed(churchId)) return result;
  const redact = (member: MemberRecord) => ({ ...member, pastoralNotes: undefined });
  return { ...result, data: (Array.isArray(result.data) ? result.data.map(redact) : redact(result.data)) as T };
}

export const listMembersFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => listInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord[]>> => { const access = await requirePortalAccess(data.churchId, "membership", "read"); return redactResult(await listMembers(access.churchId, "church-admin"), access.churchId); }
  );

export const memberAttendanceFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ churchId: z.string().optional() }).parse(data ?? {}))
  .handler(async ({ data }): Promise<MembershipResult<AttendanceRecency>> => { const access = await requirePortalAccess(data.churchId, "membership", "read"); return memberAttendanceRecency(access.churchId); });

export const nextMemberNoFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ churchId: z.string().optional() }).parse(data ?? {}))
  .handler(async ({ data }): Promise<string | null> => { const access = await requirePortalAccess(data.churchId, "membership", "read"); data.churchId = access.churchId; return nextMemberNo(data.churchId); });

export const currentChurchNameFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ churchId: z.string().optional() }).parse(data ?? {}))
  .handler(async ({ data }): Promise<string | null> => { const access = await requirePortalAccess(data.churchId, "membership", "read"); data.churchId = access.churchId; return currentChurchName(data.churchId); });

const createInput = draftSchema.extend({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

export const createMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write"); data.churchId = access.churchId;
    if (data.pastoralNotes) await requirePortalAccess(access.churchId, "membership.pastoral-notes", "write");
    const { role, ...draft } = data;
    const input: MemberInput = { ...draft, actorRole: "church-admin" };
    return redactResult(await createMember(input), access.churchId);
  });

const updateInput = z.object({
  id: z.string().min(1),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
  changes: draftSchema.partial(),
});

export const updateMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> => { const access = await requirePortalAccess(data.churchId, "membership", "write"); if (data.changes.pastoralNotes !== undefined) await requirePortalAccess(access.churchId, "membership.pastoral-notes", "write"); return redactResult(await updateMember(data.id, data.changes as MemberChange, "church-admin", access.churchId), access.churchId); }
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
    const access = await requirePortalAccess(data.churchId, "membership", "delete"); data.churchId = access.churchId; data.role = "church-admin";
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
  .handler(async ({ data }): Promise<MembershipResult<MemberRecord>> => { const access = await requirePortalAccess(data.churchId, "membership", "read"); return redactResult(await getMember(data.id, "church-admin", access.churchId), access.churchId); }
  );

//
// Check-in desk lookup: resolve a scanned permanent member number against the
// saved membership records. The desk calls this before the demo directory, so a
// real member's QR pass finds its person.
const lookupInput = z.object({ memberNo: z.string().min(1), churchId: z.string().optional() });

export const lookupMemberFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => lookupInput.parse(data))
  .handler(async ({ data }): Promise<MemberRecord | null> => {
    const access = await requirePortalAccess(data.churchId, "attendance", "read"); data.churchId = access.churchId;
    const found = await findMemberByNo(data.memberNo, data.churchId);
    return found ? { ...found, pastoralNotes: undefined } : null;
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
    async ({ data }): Promise<{ source: "saved" | "empty"; members: MemberRecord[] }> => { const access = await requirePortalAccess(data.churchId, "attendance", "read"); const result = await searchMembers(data.query, access.churchId, data.limit); return { ...result, members: result.members.map(member => ({ ...member, pastoralNotes: undefined })) }; }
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
