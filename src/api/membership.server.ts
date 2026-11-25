import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import { memberStatuses } from "@/features/membership/membership-directory";
import {
  redactMemberForViewer,
  type RedactCapabilities,
  type RedactableMember,
} from "@/features/privacy/privacy-directory";
import type {
  MemberChange,
  MemberInput,
  MemberRecord,
} from "@/features/membership/membership-directory";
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
  type AttendanceRecency,
  type MembershipResult,
} from "@/features/membership/membership.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The Church Membership endpoints, served by the `ccos-api` worker.
//
// Transport only: every handler below parses the same input, calls the same
// `requirePortalAccess(churchId, …)` guard and the same `membership.server.ts`
// function the app used to call in-process. The church is always derived from
// the session; the body may name one, and the guard refuses a mismatch.
const churchInput = z.object({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});
const churchOnly = z.object({ churchId: z.string().optional() });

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
  ministry: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  servingTitle: z.string().optional(),
  pastoralNotes: z.string().optional(),
});

/**
 * What the reader of this church's records may actually see.
 *
 * Three separate answers, because the law separates them: a reader may hold the
 * contact details yet not the birthdays, and the confidential pastoral log is a
 * third permission again. All three are asked at once — waiting for them in turn
 * would triple the latency of every member list.
 */
async function redactCapabilities(churchId: string): Promise<RedactCapabilities> {
  const identity = await import("@/lib/auth-session.server").then((m) => m.requestIdentity());
  if (identity.developer) return { contacts: true, demographics: true, pastoral: true };
  const personId = identity.session?.person.id;
  if (!personId) return { contacts: false, demographics: false, pastoral: false };
  const held = async (resource: string, action: "read" | "view-confidential") =>
    (await effectivePersonAccess(churchId, personId, resource, action)).allowed;
  const [contacts, demographics, pastoral] = await Promise.all([
    held("membership", "read"),
    held("membership", "view-confidential"),
    held("membership.pastoral-notes", "read"),
  ]);
  return { contacts, demographics, pastoral };
}

/** Apply the visibility tiers to whatever the member query returned. */
async function redactResult<T extends MemberRecord | MemberRecord[]>(
  result: MembershipResult<T>,
  churchId: string,
): Promise<MembershipResult<T>> {
  if (!result.ok) return result;
  const capabilities = await redactCapabilities(churchId);
  const redact = (member: MemberRecord) =>
    redactMemberForViewer(member as MemberRecord & RedactableMember, capabilities) as MemberRecord;
  return {
    ...result,
    data: (Array.isArray(result.data) ? result.data.map(redact) : redact(result.data)) as T,
  };
}

export const membershipApi = new Hono();

membershipApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

membershipApi.post("/list", async (c) => {
  const data = churchInput.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(
    await redactResult(await listMembers(access.churchId, "church-admin"), access.churchId),
  );
});

membershipApi.post("/attendance-recency", async (c) => {
  const data = churchOnly.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await memberAttendanceRecency(access.churchId));
});

membershipApi.post("/next-no", async (c) => {
  const data = churchOnly.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await nextMemberNo(access.churchId));
});

membershipApi.post("/church-name", async (c) => {
  const data = churchOnly.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await currentChurchName(access.churchId));
});

const createInput = draftSchema.extend({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

membershipApi.post("/create", async (c) => {
  const data = createInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  if (data.pastoralNotes)
    await requirePortalAccess(access.churchId, "membership.pastoral-notes", "write");
  const { role: _role, churchId: _churchId, ...draft } = data;
  const input: MemberInput = { ...draft, actorRole: "church-admin" };
  return c.json(await redactResult(await createMember(input), access.churchId));
});

const updateInput = z.object({
  id: z.string().min(1, "Choose a member."),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
  changes: draftSchema.partial(),
});

membershipApi.post("/update", async (c) => {
  const data = updateInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  if (data.changes.pastoralNotes !== undefined)
    await requirePortalAccess(access.churchId, "membership.pastoral-notes", "write");
  return c.json(
    await redactResult(
      await updateMember(data.id, data.changes as MemberChange, "church-admin", access.churchId),
      access.churchId,
    ),
  );
});

const idInput = z.object({
  id: z.string().min(1, "Choose a member."),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
});

membershipApi.post("/archive", async (c) => {
  const data = idInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const result = await archiveMember(data.id, "church-admin", access.churchId);
  return c.json(
    result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error },
  );
});

membershipApi.post("/get", async (c) => {
  const data = idInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(
    await redactResult(await getMember(data.id, "church-admin", access.churchId), access.churchId),
  );
});

// The check-in desk: resolve a scanned permanent member number, and type-ahead
// search. Both stay scoped to the church the usher is signed in to.
membershipApi.post("/lookup", async (c) => {
  const data = z
    .object({
      memberNo: z.string().min(1, "Enter a member number."),
      churchId: z.string().optional(),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "attendance", "read");
  const found = await findMemberByNo(data.memberNo, access.churchId);
  return c.json(found ? { ...found, pastoralNotes: undefined } : null);
});

membershipApi.post("/search", async (c) => {
  const data = z
    .object({
      query: z.string(),
      churchId: z.string().optional(),
      limit: z.number().int().min(1).max(20).default(6),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "attendance", "read");
  const result = await searchMembers(data.query, access.churchId, data.limit);
  return c.json({
    ...result,
    members: result.members.map((m) => ({ ...m, pastoralNotes: undefined })),
  });
});

// The church directory a signed-in person may switch between. No permission
// guard: it lists only the churches the session already belongs to.
membershipApi.post("/churches", async (c) => {
  const { listTenantChurches } = await import("@/lib/tenant.server");
  return c.json(await listTenantChurches());
});

membershipApi.post("/current-church-name", async (c) => {
  const data = churchOnly.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await currentChurchName(access.churchId));
});

// A refused call keeps the server's own words and a status that matches the
// reason, so the browser shows "Sign in required." rather than a server error.
membershipApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

export type { AttendanceRecency };
