import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getActivityDb, getDb } from "@/lib/db.server";
import {
  churchAuthSessions,
  churchMembers,
  churchPrivacySettings,
  churches,
  dataAccessLogs,
  donations,
  eventCheckins,
  memberConsentRecords,
  memberDataRequests,
  memberMilestones,
  people,
  prayerRequests,
} from "@/lib/schema";
import { deleteObject, presignedGetUrl } from "@/lib/storage.server";
import { storagePathProblem } from "@/lib/storage-rules";
import { sendTransactionalEmail } from "@/lib/email.server";
import {
  buildDataRequestReceivedEmail,
  buildLargeExportEmail,
  buildPrivacyBreachEmail,
  dataRequestReceivedSubject,
  largeExportSubject,
  privacyBreachSubject,
} from "@/lib/email-templates";
import { platformDomain } from "@/lib/platform-domain";
import {
  ERASED_MEMBER_NAME,
  ERASED_MEMBER_NOTE,
  consentTypeIds,
  dataRequestStatuses,
  dataRequestTypes,
  isConsentType,
  type ConsentChannel,
  type ConsentType,
  type DataRequestStatus,
  type DataRequestType,
} from "./privacy-directory";

// Server-only database work for the privacy suite.
// Pure rules (masking, retention, breach steps) live in privacy-directory.ts;
// nothing here is imported by a route or a component.

export type PrivacyResult<T> = { ok: true; data: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** A row id that says what it is, so a stored id is readable on sight. */
function privacyId(prefix: string, churchId: string): string {
  return `${prefix}_${churchId.replace(/^cch_/, "")}_${crypto.randomUUID().slice(0, 8)}`;
}

// ---------------------------------------------------------------------------
// Access log
// ---------------------------------------------------------------------------

export type AccessLogInput = {
  churchId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resource: string;
  targetEntityId?: string | null;
  targetMemberNo?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  justification?: string | null;
};

/**
 * Record that somebody looked.
 *
 * Never throws: a failed log must not take a working screen down with it, but it
 * must be visible in the worker log, so the privacy trail can be repaired rather
 * than silently lost.
 */
export async function logDataAccess(input: AccessLogInput): Promise<void> {
  try {
    // The privacy read log lives on the activity store: it is evidence, never authority.
    const db = await getActivityDb();
    await db.insert(dataAccessLogs).values({
      id: privacyId("acc", input.churchId),
      churchId: input.churchId,
      actorEmail: input.actorEmail.trim().toLowerCase(),
      actorRole: input.actorRole,
      action: input.action,
      resource: input.resource,
      targetEntityId: input.targetEntityId ?? null,
      targetMemberNo: input.targetMemberNo ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      justification: input.justification ?? null,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Could not write the data access log:", error);
  }
}

export type AccessLogEntry = {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resource: string;
  targetMemberNo: string | null;
  justification: string | null;
  timestamp: string;
};

/** The most recent reads of sensitive records, newest first. */
export async function recentAccessLogs(churchId: string, limit = 50): Promise<AccessLogEntry[]> {
  const db = await getActivityDb();
  const rows = await db
    .select()
    .from(dataAccessLogs)
    .where(eq(dataAccessLogs.churchId, churchId))
    .orderBy(desc(dataAccessLogs.timestamp))
    .limit(Math.max(1, Math.min(limit, 200)));
  return rows.map((row) => ({
    id: row.id,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    action: row.action,
    resource: row.resource,
    targetMemberNo: row.targetMemberNo,
    justification: row.justification,
    timestamp: row.timestamp,
  }));
}

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

export type ConsentInput = {
  churchId: string;
  memberId?: string | null;
  personId?: string | null;
  consentType: string;
  capturedVia: ConsentChannel;
  granted?: boolean;
  allowDirectoryListing?: boolean;
  allowMediaRelease?: boolean;
  allowBroadcastSms?: boolean;
  witnessedByAdminId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/**
 * Record one agreement, replacing the earlier one of the same kind.
 *
 * The old row is closed with `revokedAt` rather than overwritten, so the church
 * can show what a person agreed to on the day they agreed to it.
 */
export async function recordConsent(input: ConsentInput): Promise<PrivacyResult<{ id: string }>> {
  if (!isConsentType(input.consentType)) return fail("Choose what the person is agreeing to.");
  if (!input.memberId && !input.personId) {
    return fail("Name the member or the portal account this consent belongs to.");
  }
  if (!input.churchId) return fail("Church id is required.");
  const db = await getDb();
  const now = new Date().toISOString();
  const scope = input.memberId
    ? eq(memberConsentRecords.memberId, input.memberId)
    : eq(memberConsentRecords.personId, input.personId ?? "");
  await db
    .update(memberConsentRecords)
    .set({ revokedAt: now })
    .where(
      and(
        eq(memberConsentRecords.churchId, input.churchId),
        eq(memberConsentRecords.consentType, input.consentType),
        isNull(memberConsentRecords.revokedAt),
        scope,
      ),
    );

  const id = privacyId("cst", input.churchId);
  await db.insert(memberConsentRecords).values({
    id,
    churchId: input.churchId,
    memberId: input.memberId ?? null,
    personId: input.personId ?? null,
    consentType: input.consentType,
    granted: input.granted ?? true,
    allowDirectoryListing: input.allowDirectoryListing ?? false,
    allowMediaRelease: input.allowMediaRelease ?? false,
    allowBroadcastSms: input.allowBroadcastSms ?? true,
    capturedVia: input.capturedVia,
    witnessedByAdminId: input.witnessedByAdminId ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    grantedAt: now,
  });
  return { ok: true, data: { id } };
}

export type ConsentState = {
  /** The newest decision per type. A type never mentioned is simply absent. */
  current: {
    consentType: ConsentType;
    granted: boolean;
    allowDirectoryListing: boolean;
    allowMediaRelease: boolean;
    allowBroadcastSms: boolean;
    capturedVia: string;
    grantedAt: string;
    revokedAt: string | null;
  }[];
  /** True when the person has never been asked, so nothing may be assumed. */
  neverAsked: boolean;
};

/** What this member has actually agreed to, newest decision per type. */
export async function consentState(churchId: string, memberId: string): Promise<ConsentState> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(memberConsentRecords)
    .where(and(eq(memberConsentRecords.churchId, churchId), eq(memberConsentRecords.memberId, memberId)))
    .orderBy(desc(memberConsentRecords.grantedAt));
  const seen = new Set<string>();
  const current: ConsentState["current"] = [];
  for (const row of rows) {
    if (seen.has(row.consentType)) continue;
    seen.add(row.consentType);
    if (!isConsentType(row.consentType)) continue;
    current.push({
      consentType: row.consentType,
      granted: row.granted,
      allowDirectoryListing: row.allowDirectoryListing,
      allowMediaRelease: row.allowMediaRelease,
      allowBroadcastSms: row.allowBroadcastSms,
      capturedVia: row.capturedVia,
      grantedAt: row.grantedAt,
      revokedAt: row.revokedAt,
    });
  }
  return { current, neverAsked: rows.length === 0 };
}

/**
 * The signed-in person's own consents.
 *
 * A portal session carries the `people` row, not the roll row, so the member is
 * found by matching the address inside the same church. When there is no roll
 * row yet the answer says so, instead of pretending nothing was ever agreed.
 */
export async function myConsentState(input: {
  churchId: string;
  personId: string;
}): Promise<{ memberId: string | null; state: ConsentState }> {
  const empty: ConsentState = { current: [], neverAsked: true };
  const db = await getDb();
  const [seat] = await db
    .select({ email: people.email })
    .from(people)
    .where(and(eq(people.churchId, input.churchId), eq(people.id, input.personId)))
    .limit(1);
  if (!seat?.email) return { memberId: null, state: empty };
  const [member] = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, input.churchId), eq(churchMembers.email, seat.email)))
    .limit(1);
  if (!member) return { memberId: null, state: empty };
  return { memberId: member.id, state: await consentState(input.churchId, member.id) };
}

/** The types this church still has no record of, so the screen can show the gap. */
export function missingConsents(state: ConsentState): ConsentType[] {
  const held = new Set(state.current.map((row) => row.consentType));
  return consentTypeIds.filter((id) => !held.has(id));
}

// ---------------------------------------------------------------------------
// Portability: one member's own data, in one document
// ---------------------------------------------------------------------------

export type MemberExport = {
  exportedAt: string;
  church: { id: string; name: string; slug: string };
  member: Record<string, unknown>;
  milestones: { kind: string; occurredOn: string; certificateNo: string | null }[];
  attendance: { eventId: string; checkedInAt: string; method: string }[];
  giving: { receivedAt: string; amountMinor: number; fundId: string | null; method: string }[];
  consents: ConsentState["current"];
  dataRequests: { requestType: string; status: string; createdAt: string }[];
};

/**
 * Everything the church holds about one person, in one JSON document.
 *
 * This is the right of access in practice. It is returned unredacted because it
 * is the person's own record, and the read is logged so the church can show when
 * the file was handed over.
 */
export async function exportMemberData(input: {
  churchId: string;
  memberId: string;
  actorEmail: string;
  actorRole: string;
}): Promise<PrivacyResult<MemberExport>> {
  const db = await getDb();
  const [member] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, input.churchId), eq(churchMembers.id, input.memberId)))
    .limit(1);
  if (!member) return fail("That member is not on this church's roll.");
  const [church] = await db
    .select({ id: churches.id, name: churches.name, slug: churches.slug })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  if (!church) return fail("That church was not found.");

  const [milestones, checkins, gifts, consents, requests] = await Promise.all([
    db
      .select()
      .from(memberMilestones)
      .where(and(eq(memberMilestones.churchId, input.churchId), eq(memberMilestones.memberId, member.id))),
    db
      .select()
      .from(eventCheckins)
      .where(and(eq(eventCheckins.churchId, input.churchId), eq(eventCheckins.memberNo, member.permanentMemberNo))),
    db
      .select()
      .from(donations)
      .where(and(eq(donations.churchId, input.churchId), eq(donations.memberNo, member.permanentMemberNo))),
    consentState(input.churchId, member.id),
    db
      .select()
      .from(memberDataRequests)
      .where(and(eq(memberDataRequests.churchId, input.churchId), eq(memberDataRequests.memberId, member.id))),
  ]);

  await logDataAccess({
    churchId: input.churchId,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: "export_member",
    resource: "member_export",
    targetEntityId: member.id,
    targetMemberNo: member.permanentMemberNo,
  });

  return {
    ok: true,
    data: {
      exportedAt: new Date().toISOString(),
      church,
      member: { ...member },
      milestones: milestones.map((row) => ({
        kind: row.kind,
        occurredOn: row.occurredOn,
        certificateNo: row.certificateNo ?? null,
      })),
      attendance: checkins.map((row) => ({
        eventId: row.eventId,
        checkedInAt: row.checkedInAt,
        method: row.method,
      })),
      giving: gifts.map((row) => ({
        receivedAt: row.receivedAt,
        amountMinor: row.amountMinor,
        fundId: row.fundId ?? null,
        method: row.method,
      })),
      consents: consents.current,
      dataRequests: requests.map((row) => ({
        requestType: row.requestType,
        status: row.status,
        createdAt: row.createdAt,
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// Large exports
// ---------------------------------------------------------------------------

/** The number of records that turns a routine download into a noticed event. */
export const LARGE_EXPORT_THRESHOLD = 50;

/**
 * Say something when a big slice of the roll leaves.
 *
 * A directory download of one or two names is ordinary work. Fifty-odd at once
 * is a movement of personal data, so it is written into the access log with the
 * actor named and mailed to the people who are responsible for the church's
 * data. The download itself is never blocked: refusing it would push the same
 * export to a screen reader or a copy-paste, and leave no record at all.
 */
export async function noteDirectoryExport(input: {
  churchId: string;
  churchName: string;
  churchSlug: string;
  count: number;
  actorEmail: string;
  actorRole: string;
}): Promise<{ notified: boolean }> {
  if (input.count <= LARGE_EXPORT_THRESHOLD) return { notified: false };
  const db = await getDb();

  await logDataAccess({
    churchId: input.churchId,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: "export_directory",
    resource: "church_members",
    targetEntityId: `${input.count} records`,
    justification: `Directory export of ${input.count} member records.`,
  });

  const watchers = await db
    .select({ email: people.email, roleSlug: people.roleSlug })
    .from(people)
    .where(
      and(
        eq(people.churchId, input.churchId),
        eq(people.status, "active"),
        inArray(people.roleSlug, ["church-admin", "senior-pastor"]),
      ),
    );

  const url = `https://${input.churchSlug}.${platformDomain()}/settings`;
  let notified = false;
  for (const watcher of watchers) {
    if (!watcher.email || watcher.email === input.actorEmail) continue;
    const sent = await sendTransactionalEmail({
      to: watcher.email,
      subject: largeExportSubject(input.churchName, input.count),
      html: buildLargeExportEmail({
        churchName: input.churchName,
        count: input.count,
        exportedBy: input.actorEmail,
        platformUrl: url,
      }),
      text: `${input.churchName} exported ${input.count} member records. It was done by ${input.actorEmail}. If you did not expect this, declare an incident on the privacy screen: ${url}`,
      churchName: input.churchName,
    }).catch(() => undefined);
    if (sent) notified = true;
  }
  return { notified };
}

// ---------------------------------------------------------------------------
// Rectification and erasure
// ---------------------------------------------------------------------------

export type DataRequestInput = {
  churchId: string;
  memberId?: string | null;
  memberNo?: string | null;
  requestType: string;
  requestedByEmail: string;
  details?: string | null;
  reason?: string | null;
};

export async function submitDataRequest(
  input: DataRequestInput,
): Promise<PrivacyResult<{ id: string }>> {
  const known = dataRequestTypes.some((type) => type.id === input.requestType);
  if (!known) return fail("Choose whether this is a correction or an erasure.");
  const email = input.requestedByEmail.trim().toLowerCase();
  if (!email.includes("@")) return fail("Enter the email address this request comes from.");
  if (!input.memberId && !input.memberNo) {
    return fail("Say which member this request is about.");
  }
  const db = await getDb();
  const id = privacyId("dpr", input.churchId);
  await db.insert(memberDataRequests).values({
    id,
    churchId: input.churchId,
    memberId: input.memberId ?? null,
    memberNo: input.memberNo ?? null,
    requestType: input.requestType,
    requestedByEmail: email,
    details: input.details?.trim() || null,
    reason: input.reason?.trim() || null,
    status: "pending",
  });

  // A receipt in the person's inbox is the proof the request was received on a
  // date. A failed email never loses the request — the row is already saved.
  const [church] = await db
    .select({ name: churches.name })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  await sendTransactionalEmail({
    to: email,
    subject: dataRequestReceivedSubject(church?.name ?? "your church"),
    html: buildDataRequestReceivedEmail({
      churchName: church?.name ?? "your church",
      memberNo: input.memberNo ?? "on file",
      requestType: input.requestType,
    }),
    text: `${church?.name ?? "Your church"} has received your request to ${
      input.requestType === "erasure" ? "erase" : "correct"
    } the personal data held about you. A church administrator will review it.`,
    churchName: church?.name,
  }).catch(() => undefined);

  return { ok: true, data: { id } };
}

export type DataRequestEntry = {
  id: string;
  memberId: string | null;
  memberNo: string | null;
  requestType: DataRequestType | string;
  requestedByEmail: string;
  details: string | null;
  reason: string | null;
  status: DataRequestStatus | string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
};

/** The correction and erasure queue, oldest first so nobody is forgotten. */
export async function dataRequestQueue(
  churchId: string,
  status?: string,
): Promise<DataRequestEntry[]> {
  const db = await getDb();
  const where = status
    ? and(eq(memberDataRequests.churchId, churchId), eq(memberDataRequests.status, status))
    : eq(memberDataRequests.churchId, churchId);
  const rows = await db
    .select()
    .from(memberDataRequests)
    .where(where)
    .orderBy(memberDataRequests.createdAt);
  return rows.map((row) => ({
    id: row.id,
    memberId: row.memberId,
    memberNo: row.memberNo,
    requestType: row.requestType,
    requestedByEmail: row.requestedByEmail,
    details: row.details,
    reason: row.reason,
    status: row.status,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt,
  }));
}

/**
 * Close a request, and carry it out when it is approved.
 *
 * A correction is applied to the allowed fields only — a person may fix their own
 * details, not award themselves a ministry or change their roll number. An
 * erasure anonymises the member instead of deleting the row, because the number
 * and the giving totals have to survive an audit.
 */
export async function decideDataRequest(input: {
  churchId: string;
  requestId: string;
  status: string;
  decisionNote?: string | null;
  actorEmail: string;
  actorRole: string;
}): Promise<PrivacyResult<{ status: string; erased: boolean }>> {
  if (!(dataRequestStatuses as readonly string[]).includes(input.status)) {
    return fail("Choose approve, reject or complete.");
  }
  const db = await getDb();
  const [request] = await db
    .select()
    .from(memberDataRequests)
    .where(
      and(eq(memberDataRequests.id, input.requestId), eq(memberDataRequests.churchId, input.churchId)),
    )
    .limit(1);
  if (!request) return fail("That request was not found.");

  const now = new Date().toISOString();
  let erased = false;
  let outcome = input.status;

  if (input.status === "approved" || input.status === "completed") {
    if (!request.memberId) return fail("That request is not linked to a member on the roll.");
    if (request.requestType === "erasure") {
      const result = await anonymizeMember({
        churchId: input.churchId,
        memberId: request.memberId,
        actorEmail: input.actorEmail,
        actorRole: input.actorRole,
        reason: request.reason ?? "Erasure request under RA 10173.",
      });
      if (!result.ok) return result;
      erased = true;
      outcome = "completed";
    } else {
      const result = await applyCorrection({
        churchId: input.churchId,
        memberId: request.memberId,
        details: request.details,
      });
      if (!result.ok) return result;
      outcome = "completed";
    }
  }

  await db
    .update(memberDataRequests)
    .set({
      status: outcome,
      decidedBy: input.actorEmail.trim().toLowerCase(),
      decidedAt: now,
      decisionNote: input.decisionNote?.trim() || request.decisionNote,
      completedAt: outcome === "completed" ? now : null,
      updatedAt: now,
    })
    .where(eq(memberDataRequests.id, request.id));

  return { ok: true, data: { status: outcome, erased } };
}

/** The fields a person may correct themselves, and nothing else. */
const correctableFields = [
  "phone",
  "email",
  "homeAddress",
  "birthday",
  "civilStatus",
  "socialMedia",
  "emergencyContact",
  "emergencyPhone",
] as const;

async function applyCorrection(input: {
  churchId: string;
  memberId: string;
  details: string | null;
}): Promise<PrivacyResult<{ changed: string[] }>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.details ?? "{}");
  } catch {
    return fail("The correction details are not readable. Save them again as field/value pairs.");
  }
  if (!parsed || typeof parsed !== "object") return fail("Enter the corrected details.");
  const wanted = parsed as Record<string, unknown>;
  const patch: Record<string, string | null> = {};
  for (const field of correctableFields) {
    if (!(field in wanted)) continue;
    const value = wanted[field];
    if (value === null || typeof value === "string") {
      patch[field] = typeof value === "string" ? value.trim() || null : null;
    }
  }
  const changed = Object.keys(patch);
  if (changed.length === 0) return fail("Nothing in that request can be corrected here.");
  const db = await getDb();
  await db
    .update(churchMembers)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(and(eq(churchMembers.churchId, input.churchId), eq(churchMembers.id, input.memberId)));
  return { ok: true, data: { changed } };
}

/**
 * Erase a person's details while keeping the roll honest.
 *
 * The permanent member number stays — it is a sequence, and a gap in it is a
 * question nobody can answer later. Giving totals also stay, because they are
 * the church's financial records, not the person's profile. Everything that
 * names or contacts the person goes.
 */
export async function anonymizeMember(input: {
  churchId: string;
  memberId: string;
  actorEmail: string;
  actorRole: string;
  reason?: string;
}): Promise<PrivacyResult<{ memberNo: string }>> {
  const db = await getDb();
  const [member] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, input.churchId), eq(churchMembers.id, input.memberId)))
    .limit(1);
  if (!member) return fail("That member is not on this church's roll.");

  // The avatar is a stored file, not a column value, so it has to go from the
  // bucket as well or the erasure only hides the photo instead of removing it.
  if (member.avatarUrl) {
    const key = storageKeyFromUrl(member.avatarUrl);
    if (key) await deleteObject(key).catch(() => undefined);
  }

  const now = new Date().toISOString();
  // A hashed address keeps the row unique without keeping the address. The
  // domain is deliberately invalid so nothing can be sent to it.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${input.churchId}:${member.email ?? member.id}`),
  );
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);

  await db
    .update(churchMembers)
    .set({
      firstName: ERASED_MEMBER_NAME,
      lastName: "",
      title: null,
      email: `erased+${hash}@removed.invalid`,
      phone: null,
      socialMedia: null,
      homeAddress: null,
      birthday: null,
      civilStatus: null,
      emergencyContact: null,
      emergencyPhone: null,
      familyNotes: null,
      avatarUrl: null,
      pastoralNotes: ERASED_MEMBER_NOTE,
      familyRole: null,
      status: "inactive",
      updatedAt: now,
    })
    .where(eq(churchMembers.id, member.id));

  await db
    .update(memberConsentRecords)
    .set({ revokedAt: now })
    .where(
      and(
        eq(memberConsentRecords.churchId, input.churchId),
        eq(memberConsentRecords.memberId, member.id),
        isNull(memberConsentRecords.revokedAt),
      ),
    );

  // The portal account is a separate row. Leaving it alive would leave the
  // person able to sign in to a record that no longer describes them, so the
  // seat is suspended, the identity link is cut, and every live session of
  // theirs in this church is deleted.
  const erasedEmail = `erased+${hash}@removed.invalid`;
  if (member.email) {
    const [seat] = await db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.churchId, input.churchId), eq(people.email, member.email)))
      .limit(1);
    if (seat) {
      await db
        .update(people)
        .set({
          workosUserId: null,
          fullName: ERASED_MEMBER_NAME,
          email: erasedEmail,
          title: null,
          avatarUrl: null,
          phone: null,
          notes: null,
          status: "suspended",
          updatedAt: now,
        })
        .where(eq(people.id, seat.id));
      await db
        .delete(churchAuthSessions)
        .where(
          and(eq(churchAuthSessions.churchId, input.churchId), eq(churchAuthSessions.personId, seat.id)),
        );
    }
  }

  await logDataAccess({
    churchId: input.churchId,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: "erase_member",
    resource: "church_members",
    targetEntityId: member.id,
    targetMemberNo: member.permanentMemberNo,
    justification: input.reason ?? "Erasure under RA 10173 s.16(e).",
  });

  return { ok: true, data: { memberNo: member.permanentMemberNo } };
}

/** Pull the storage key back out of a public file address, when it is ours. */
function storageKeyFromUrl(url: string): string | null {
  const base = (process.env["R2_PUBLIC_URL"] ?? "").replace(/\/+$/, "");
  if (!base || !url.startsWith(`${base}/`)) return null;
  const key = url.slice(base.length + 1);
  if (!key || key.includes("..")) return null;
  try {
    return decodeURIComponent(key);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------
/**
 * Run the retention sweep for every church, as the monthly schedule does.
 *
 * One church failing is logged and skipped: a single bad row must not stop every
 * other church's cleanup, and the report still names what was done.
 */
export async function runRetentionForAllChurches(): Promise<
  RetentionReport & { churches: number; failed: string[] }
> {
  const db = await getDb();
  const rows = await db.select({ id: churches.id }).from(churches);
  const total: RetentionReport & { churches: number; failed: string[] } = {
    visitorNamesCleared: 0,
    answeredPrayersArchived: 0,
    inactiveMembersDue: 0,
    ranAt: new Date().toISOString(),
    churches: 0,
    failed: [],
  };
  for (const row of rows) {
    try {
      const report = await runRetentionSweep(row.id);
      total.churches += 1;
      total.visitorNamesCleared += report.visitorNamesCleared;
      total.answeredPrayersArchived += report.answeredPrayersArchived;
      total.inactiveMembersDue += report.inactiveMembersDue;
    } catch (error) {
      total.failed.push(row.id);
      console.error(`Retention sweep failed for ${row.id}:`, error);
    }
  }
  return total;
}

export type RetentionReport = {
  visitorNamesCleared: number;
  answeredPrayersArchived: number;
  inactiveMembersDue: number;
  ranAt: string;
};

/**
 * Apply the retention rules that are safe to apply without asking.
 *
 * Two things happen on their own: a visitor's name is cleared from check-ins that
 * are over a year old (the count stays, so attendance reporting is unchanged),
 * and answered public prayer needs over a year old are archived.
 *
 * An inactive member is only *counted*. Erasing a member is a legal decision for
 * the church to take through the erasure queue, not something a scheduled job
 * should decide at 2am.
 */
export async function runRetentionSweep(churchId: string): Promise<RetentionReport> {
  const db = await getDb();
  const now = new Date();
  const visitorCutoff = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString();
  const memberCutoff = new Date(now.getTime() - 730 * 24 * 60 * 60 * 1000).toISOString();

  const cleared = await db
    .update(eventCheckins)
    .set({ memberName: "Visitor (name cleared)" })
    .where(
      and(
        eq(eventCheckins.churchId, churchId),
        lt(eventCheckins.checkedInAt, visitorCutoff),
        sql`${eventCheckins.memberNo} NOT IN (SELECT permanent_member_no FROM church_members WHERE church_id = ${churchId})`,
      ),
    )
    .returning({ id: eventCheckins.id });

  const archived = await db
    .update(prayerRequests)
    .set({ status: "archived", updatedAt: now.toISOString() })
    .where(
      and(
        eq(prayerRequests.churchId, churchId),
        eq(prayerRequests.status, "answered"),
        eq(prayerRequests.confidentiality, "public"),
        lt(prayerRequests.updatedAt, visitorCutoff),
      ),
    )
    .returning({ id: prayerRequests.id });

  const due = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(
      and(
        eq(churchMembers.churchId, churchId),
        eq(churchMembers.status, "inactive"),
        lt(churchMembers.updatedAt, memberCutoff),
      ),
    );

  return {
    visitorNamesCleared: cleared.length,
    answeredPrayersArchived: archived.length,
    inactiveMembersDue: due.length,
    ranAt: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Data Protection Officer and the breach drill
// ---------------------------------------------------------------------------

export type PrivacyOfficer = {
  dpoName: string | null;
  dpoEmail: string | null;
  dpoPhone: string | null;
  privacyManualUrl: string | null;
  incidents: { at: string; by: string; note: string; sessionsRevoked: number }[];
  named: boolean;
};

export async function privacyOfficer(churchId: string): Promise<PrivacyOfficer> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(churchPrivacySettings)
    .where(eq(churchPrivacySettings.churchId, churchId))
    .limit(1);
  let incidents: PrivacyOfficer["incidents"] = [];
  if (row?.incidentLog) {
    try {
      const parsed: unknown = JSON.parse(row.incidentLog);
      if (Array.isArray(parsed)) {
        incidents = parsed.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const entry = item as Record<string, unknown>;
          return [
            {
              at: String(entry["at"] ?? ""),
              by: String(entry["by"] ?? ""),
              note: String(entry["note"] ?? ""),
              sessionsRevoked: Number(entry["sessionsRevoked"] ?? 0),
            },
          ];
        });
      }
    } catch {
      incidents = [];
    }
  }
  return {
    dpoName: row?.dpoName ?? null,
    dpoEmail: row?.dpoEmail ?? null,
    dpoPhone: row?.dpoPhone ?? null,
    privacyManualUrl: row?.privacyManualUrl ?? null,
    incidents,
    named: Boolean(row?.dpoName && row?.dpoEmail),
  };
}

export async function savePrivacyOfficer(input: {
  churchId: string;
  dpoName?: string | null;
  dpoEmail?: string | null;
  dpoPhone?: string | null;
  privacyManualUrl?: string | null;
}): Promise<PrivacyResult<PrivacyOfficer>> {
  const email = (input.dpoEmail ?? "").trim().toLowerCase();
  const name = (input.dpoName ?? "").trim();
  if (!name) return fail("Name the officer the NPC should contact.");
  if (!email.includes("@")) return fail("Enter the officer's email address so a report can reach them.");
  const db = await getDb();
  const now = new Date().toISOString();
  const [existing] = await db
    .select()
    .from(churchPrivacySettings)
    .where(eq(churchPrivacySettings.churchId, input.churchId))
    .limit(1);
  const values = {
    dpoName: name,
    dpoEmail: email,
    dpoPhone: (input.dpoPhone ?? "").trim() || null,
    privacyManualUrl: (input.privacyManualUrl ?? "").trim() || null,
    updatedAt: now,
  };
  if (existing) {
    await db
      .update(churchPrivacySettings)
      .set(values)
      .where(eq(churchPrivacySettings.churchId, input.churchId));
  } else {
    await db.insert(churchPrivacySettings).values({ churchId: input.churchId, ...values });
  }
  return { ok: true, data: await privacyOfficer(input.churchId) };
}

export type BreachResult = {
  sessionsRevoked: number;
  officer: PrivacyOfficer;
  note: string;
  /** True when the officer was actually emailed, false when no address is on file. */
  officerEmailed: boolean;
};

/**
 * Contain a suspected breach: sign the whole church out, then write it down.
 *
 * Sessions go first because a stolen key stops working the moment the row it
 * points at is gone — everything else (the report, the emails) can happen after
 * that without leaving the door open.
 */
export async function declareBreach(input: {
  churchId: string;
  actorEmail: string;
  note: string;
}): Promise<PrivacyResult<BreachResult>> {
  const note = input.note.trim();
  if (note.length < 10) return fail("Describe what happened in a sentence or two.");
  const db = await getDb();
  const revoked = await db
    .delete(churchAuthSessions)
    .where(eq(churchAuthSessions.churchId, input.churchId))
    .returning({ id: churchAuthSessions.id });

  const officer = await privacyOfficer(input.churchId);
  const incidents = [
    {
      at: new Date().toISOString(),
      by: input.actorEmail.trim().toLowerCase(),
      note,
      sessionsRevoked: revoked.length,
    },
    ...officer.incidents,
  ];
  await db
    .update(churchPrivacySettings)
    .set({ incidentLog: JSON.stringify(incidents.slice(0, 50)), updatedAt: new Date().toISOString() })
    .where(eq(churchPrivacySettings.churchId, input.churchId));

  await logDataAccess({
    churchId: input.churchId,
    actorEmail: input.actorEmail,
    actorRole: "church-admin",
    action: "declare_breach",
    resource: "church_auth_sessions",
    justification: note,
  });

  // The officer is told the same day, as NPC Circular 16-03 expects. A church
  // with no officer named gets no email — and the screen says so, because an
  // incident nobody was told about is the gap the rule exists to close.
  const [church] = await db
    .select({ name: churches.name, slug: churches.slug })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  let officerEmailed = false;
  const officerNow = await privacyOfficer(input.churchId);
  if (officerNow.dpoEmail) {
    const sent = await sendTransactionalEmail({
      to: officerNow.dpoEmail,
      subject: privacyBreachSubject(church?.name ?? "your church"),
      html: buildPrivacyBreachEmail({
        churchName: church?.name ?? "your church",
        note,
        sessionsRevoked: revoked.length,
        officerName: officerNow.dpoName ?? "",
        reportedBy: input.actorEmail,
        platformUrl: `https://${church?.slug ?? ""}.${platformDomain()}/settings`,
      }),
      text: `A security incident was declared for ${church?.name ?? "your church"}. ${note} ${revoked.length} session(s) signed out. Under NPC Circular 16-03 the NPC must be told within 72 hours if personal data was exposed.`,
      churchName: church?.name,
    }).catch(() => ({ ok: false as const, error: "send failed" }));
    officerEmailed = sent.ok;
  }

  return {
    ok: true,
    data: {
      sessionsRevoked: revoked.length,
      officer: officerNow,
      note,
      officerEmailed,
    },
  };
}

// ---------------------------------------------------------------------------
// Secure file access
// ---------------------------------------------------------------------------

export type FileLinkResult = { url: string | null; expiresInSeconds: number; key: string };

/**
 * A short-lived link to one stored file, after the path is proved to be ours.
 *
 * The path check is the whole security model: a key that starts with another
 * tenant's id is refused before any signing happens, so a guessed path can never
 * fetch somebody else's document.
 */
export async function secureFileLink(input: {
  churchId: string;
  key: string;
  expiresInSeconds?: number;
}): Promise<PrivacyResult<FileLinkResult>> {
  const key = input.key.trim().replace(/^\/+/, "");
  const pathProblem = storagePathProblem(key, input.churchId);
  if (pathProblem) return fail(pathProblem);
  const seconds = input.expiresInSeconds ?? 900;
  const url = await presignedGetUrl(key, seconds);
  return { ok: true, data: { url, expiresInSeconds: seconds, key } };
}
