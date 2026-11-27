import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { daughterChurchesOf } from "@/lib/church-scope.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import { memberStatuses, inactivityWindowStart } from "@/features/membership/membership-directory";
import {
  capabilitiesFromPermissions,
  platformCapabilities,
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
  listMembersPage,
  mergeDaughterRoll,
  renumberRoll,
  memberAttendanceRecency,
  memberAttendanceHistory,
  nextMemberNo,
  searchMembers,
  updateMember,
  type AttendanceRecency,
  type MemberAttendanceHistory,
  type MembershipResult,
} from "@/features/membership/membership.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import {
  memberCreateInputSchema,
  memberIdInputSchema,
  memberPageInputSchema,
  memberQrIssueInputSchema,
  memberScanInputSchema,
  memberUpdateInputSchema,
  membershipActorInputSchema,
  membershipMergeInputSchema,
  membershipScopeInputSchema,
} from "@/schemas/membership.schema";

// The Church Membership endpoints, served by the `ccos-api` worker.
//
// Transport only: every handler below parses the same input, calls the same
// `requirePortalAccess(churchId, …)` guard and the same `membership.server.ts`
// function the app used to call in-process. The church is always derived from
// the session; the body may name one, and the guard refuses a mismatch.

/**
 * What the reader of this church's records may actually see.
 *
 * Three separate answers, because the law separates them: a reader may hold the
 * contact details yet not the birthdays, and the confidential pastoral log is a
 * third permission again. All the grants are asked at once — waiting for them in
 * turn would triple the latency of every member list.
 *
 * Masking is decided by the **Confidential** permission (`membership` ×
 * `view-confidential`), never by the seat's name: the seat list only decides what
 * the seeder grants by default, so a church can give Confidential to its own
 * secretariat, or take it off a seat that should never have held it, and the
 * register follows without a code change.
 */
async function redactCapabilities(churchId: string): Promise<RedactCapabilities> {
  const identity = await import("@/lib/auth-session.server").then((m) => m.requestIdentity());
  if (identity.developer) return { contacts: true, demographics: true, pastoral: true };
  const person = identity.session?.person;
  if (!person) return capabilitiesFromPermissions({ confidential: false, pastoral: false });
  // A platform session is the console's own sign-in. `developer` is false while a
  // session exists, and its role slug is a platform tier (`platform-owner`) rather
  // than a church seat, so it has to be answered by tier here — otherwise it fell
  // through to church permissions a platform operator was never granted, and the
  // owner saw masked numbers in the churches they own.
  if (identity.session?.isPlatform) return platformCapabilities(person.platformRole);
  const held = async (resource: string, action: "read" | "view-confidential") => {
    try {
      return (await effectivePersonAccess(churchId, person.id, resource, action)).allowed;
    } catch {
      // If the permission store cannot be read, send nothing raw: deny.
      return false;
    }
  };
  const [confidential, pastoral] = await Promise.all([
    held("membership", "view-confidential"),
    // The same action the pastoral log itself is guarded with, so the two can
    // never drift into disagreeing about who may read a care note.
    held("membership.pastoral-notes", "view-confidential"),
  ]);
  return capabilitiesFromPermissions({ confidential, pastoral });
}

/**
 * RA 10173 s.11(c): reading unmasked contact details is written down.
 *
 * Only a reply that really carried raw values writes a row. A masked reply is not
 * an access to personal data — the data never left the server — so a leader who
 * sees `0917-***-4567` is not logged as having read the number.
 */
async function logUnmaskedRead(
  churchId: string,
  target: { count: number; memberId?: string; memberNo?: string | null },
  headers: { ip: string | null; agent: string | null },
): Promise<void> {
  const identity = await import("@/lib/auth-session.server").then((m) => m.requestIdentity());
  const { logDataAccess } = await import("@/features/privacy/privacy.server");
  const person = identity.session?.person;
  await logDataAccess({
    churchId,
    actorEmail: person?.email ?? "unknown",
    actorRole: person?.roleSlug ?? (identity.developer ? "developer" : "unknown"),
    action: "view_unmasked_pii",
    resource: "church_members",
    targetEntityId: target.memberId ?? null,
    targetMemberNo: target.memberNo ?? `batch_list_${target.count}`,
    ipAddress: headers.ip,
    userAgent: headers.agent,
    justification: "Pastoral care and member contact inspection",
  });
}

/** The caller's side of the wire, as far as Cloudflare reports it. */
function wireHeaders(c: { req: { header: (name: string) => string | undefined } }) {
  return {
    ip: c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? null,
    agent: c.req.header("user-agent") ?? null,
  };
}

/** Apply the visibility tiers to whatever the member query returned. */
async function redactResult<T extends MemberRecord | MemberRecord[]>(
  result: MembershipResult<T>,
  churchId: string,
  known?: RedactCapabilities,
): Promise<MembershipResult<T>> {
  if (!result.ok) return result;
  const capabilities = known ?? (await redactCapabilities(churchId));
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
  const data = membershipActorInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const capabilities = await redactCapabilities(access.churchId);
  const result = await redactResult(
    await listMembers(access.churchId, "church-admin"),
    access.churchId,
    capabilities,
  );
  // One row per visit to the directory, not one per member: the record that
  // matters is that this person opened fifty contact details in one go.
  if (capabilities.contacts && result.ok)
    await logUnmaskedRead(
      access.churchId,
      { count: Array.isArray(result.data) ? result.data.length : 1 },
      wireHeaders(c),
    );
  return c.json(result);
});

membershipApi.post("/page", async (c) => {
  const data = memberPageInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const capabilities = await redactCapabilities(access.churchId);
  // The list picked in the sidebar decides what the WHERE clause holds: a
  // membership status, a baptism test, or attendance recency. The demo device
  // church never reaches here with an attendance filter, because it keeps its
  // own roll locally.
  const view = data.view ?? "all";
  const result = await listMembersPage(access.churchId, "church-admin", {
    page: data.page,
    pageSize: data.pageSize,
    query: data.query,
    ministry: data.ministry,
    statuses: view === "active" || view === "new_convert" || view === "under_care" ? [view] : undefined,
    baptized: view === "baptized" ? true : undefined,
    inactiveBefore: view === "inactive_attendance" ? inactivityWindowStart() : undefined,
    householdId: data.household && data.household !== "none" ? data.household : undefined,
    noHousehold: data.household === "none",
    ownChurchOnly: data.ownChurchOnly,
  });
  if (!result.ok) return c.json(result);
  const redacted = {
    ...result,
    data: {
      ...result.data,
      members: result.data.members.map(
        (member) =>
          redactMemberForViewer(member as MemberRecord & RedactableMember, capabilities) as MemberRecord,
      ),
    },
  };
  // One row per visit to the directory, not one per member: the record that
  // matters is that this person opened a whole page of contact details.
  if (capabilities.contacts)
    await logUnmaskedRead(access.churchId, { count: redacted.data.members.length }, wireHeaders(c));
  return c.json(redacted);
});

membershipApi.post("/renumber", async (c) => {
  const data = membershipActorInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(await renumberRoll(access.churchId, "church-admin"));
});

membershipApi.post("/merge-roll", async (c) => {
  const data = membershipMergeInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(
    await mergeDaughterRoll(
      { churchId: access.churchId, daughterChurchId: data.daughterChurchId },
      "church-admin",
    ),
  );
});

membershipApi.post("/daughters", async (c) => {
  const data = membershipActorInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await daughterChurchesOf(access.churchId));
});

membershipApi.post("/attendance-recency", async (c) => {
  const data = membershipScopeInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await memberAttendanceRecency(access.churchId));
});

// How active one person is, for the profile. Held to the same "read the roll"
// grant that opened the record it sits in.
membershipApi.post("/attendance-history", async (c) => {
  const data = memberIdInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await memberAttendanceHistory(data.id, access.churchId));
});

membershipApi.post("/next-no", async (c) => {
  const data = membershipScopeInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await nextMemberNo(access.churchId));
});

membershipApi.post("/church-name", async (c) => {
  const data = membershipScopeInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await currentChurchName(access.churchId));
});

membershipApi.post("/create", async (c) => {
  const data = memberCreateInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  if (data.pastoralNotes)
    await requirePortalAccess(access.churchId, "membership.pastoral-notes", "write");
  const { role: _role, churchId: _churchId, ...draft } = data;
  const input: MemberInput = { ...draft, actorRole: "church-admin" };
  return c.json(await redactResult(await createMember(input), access.churchId));
});

membershipApi.post("/update", async (c) => {
  const data = memberUpdateInputSchema.parse(await readBody(c));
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

membershipApi.post("/archive", async (c) => {
  const data = memberIdInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const result = await archiveMember(data.id, "church-admin", access.churchId);
  return c.json(
    result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error },
  );
});

membershipApi.post("/get", async (c) => {
  const data = memberIdInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const capabilities = await redactCapabilities(access.churchId);
  const result = await redactResult(
    await getMember(data.id, "church-admin", access.churchId),
    access.churchId,
    capabilities,
  );
  if (capabilities.contacts && result.ok)
    await logUnmaskedRead(
      access.churchId,
      {
        count: 1,
        memberId: result.data.id,
        memberNo: result.data.permanentMemberNo ?? null,
      },
      wireHeaders(c),
    );
  return c.json(result);
});

// A person's permanent QR pass: one code per identity, the same code every
// time it is printed, and honoured inside the scanning church only.
membershipApi.post("/qr/issue", async (c) => {
  const data = memberQrIssueInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const member = await getMember(data.id, "church-admin", access.churchId);
  if (!member.ok) return c.json(member);
  const { ensurePermanentPass } = await import("@/features/membership/member-identity.server");
  const issued = await ensurePermanentPass(data.id);
  if (!issued)
    return c.json({ ok: false, error: "That member is not on this church's roll." }, 404);
  return c.json({
    ok: true,
    tokenId: issued.tokenId,
    payload: issued.payload,
    memberNo: member.data.permanentMemberNo,
  });
});

membershipApi.post("/qr/list", async (c) => {
  const data = memberIdInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const member = await getMember(data.id, "church-admin", access.churchId);
  if (!member.ok) return c.json(member);
  const { listMemberQr } = await import("@/features/membership/member-identity.server");
  return c.json({ ok: true, codes: await listMemberQr(data.id) });
});

// What the scanner read, answered inside the church the usher is signed in to.
membershipApi.post("/scan", async (c) => {
  const data = memberScanInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "attendance", "read");
  const { resolveMemberScan } = await import("@/features/membership/member-identity.server");
  return c.json(await resolveMemberScan(data.raw, access.churchId));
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
  const data = membershipScopeInputSchema.parse((await readBody(c)) || {});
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
