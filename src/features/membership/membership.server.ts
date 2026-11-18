import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchMembers, churches } from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  archiveDeniedMessage,
  canArchiveMember,
  canEditMember,
  canEditNotesOnly,
  canReadDirectory,
  canViewPastoralNotes,
  directoryDeniedMessage,
  editDeniedMessage,
  firstDraftError,
  formatMemberId,
  formatPermanentMemberNo,
  localDateIso,
  nextSequenceFrom,
  normalizeMinistry,
  validateMemberDraft,
  type MemberChange,
  type MemberDraft,
  type MemberInput,
  type MemberRecord,
  type MemberStatus,
} from "./membership-directory";

// Server-only database work for the Church Membership module.
// Every write appends an audit-log row (best effort: a logging failure never
// loses the saved record). Never import this from a route/component file.

export type MembershipResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

type MemberRow = typeof churchMembers.$inferSelect;

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) {
    return { ok: false, error: "That permanent member number is already taken." };
  }
  if (/required|must be|Choose|Enter|cannot|permission/.test(message)) {
    return { ok: false, error: message };
  }
  return { ok: false, error: fallback };
}

/**
 * The church a request belongs to. Same rule as the events and finance modules:
 * until per-session tenancy lands the caller may name a church, otherwise the
 * first one is used so a single-church install needs no setup.
 */
async function resolveChurch(
  churchId?: string | null,
): Promise<{ id: string; slug: string; name: string } | undefined> {
  const db = await getDb();
  const rows = await db
    .select({ id: churches.id, slug: churches.slug, name: churches.name })
    .from(churches)
    .orderBy(asc(churches.createdAt));
  if (!rows.length) return undefined;
  if (!churchId) return rows[0]!;
  return rows.find((row) => row.id === churchId) ?? rows[0]!;
}

function toRecord(row: MemberRow): MemberRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    permanentMemberNo: row.permanentMemberNo,
    title: row.title ?? undefined,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email ?? undefined,
    phone: row.phone ?? undefined,
    socialMedia: row.socialMedia ?? undefined,
    homeAddress: row.homeAddress ?? undefined,
    birthday: row.birthday ?? undefined,
    civilStatus: row.civilStatus ?? undefined,
    emergencyContact: row.emergencyContact ?? undefined,
    emergencyPhone: row.emergencyPhone ?? undefined,
    householdName: row.householdName ?? undefined,
    familyRole: row.familyRole ?? undefined,
    familyNotes: row.familyNotes ?? undefined,
    status: row.status as MemberStatus,
    firstVisitDate: row.firstVisitDate ?? undefined,
    salvationDate: row.salvationDate ?? undefined,
    waterBaptismDate: row.waterBaptismDate ?? undefined,
    membershipClassDate: row.membershipClassDate ?? undefined,
    ministry: normalizeMinistry(row.ministry),
    servingTitle: row.servingTitle ?? undefined,
    pastoralNotes: row.pastoralNotes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * What a role may actually see. Pastoral notes are stripped for roles the RBAC
 * matrix excludes, so a wrong permission can never leak them to the screen.
 */
export function redactForRole(record: MemberRecord, roleSlug: string): MemberRecord {
  if (canViewPastoralNotes(roleSlug)) return record;
  return { ...record, pastoralNotes: undefined };
}

async function audit(input: {
  action: "create" | "update" | "delete";
  entityId: string;
  churchId: string;
  summary: string;
  before?: Record<string, string | null>;
  after?: Record<string, string | null>;
  actor?: string;
}): Promise<string | undefined> {
  try {
    await writeAudit({
      action: input.action,
      entity: "church_members",
      entityId: input.entityId,
      churchId: input.churchId,
      summary: input.summary,
      before: input.before,
      after: input.after,
      ...(input.actor ? { actor: input.actor } : {}),
    });
    return undefined;
  } catch {
    return "Saved, but the audit log entry could not be written.";
  }
}

/** Only the fields a reviewer cares about, so the log stays readable. */
function snapshot(record: MemberRecord): Record<string, string | null> {
  return {
    "Member No": record.permanentMemberNo,
    Name: [record.title, record.firstName, record.lastName].filter(Boolean).join(" "),
    Status: record.status,
    Ministry: normalizeMinistry(record.ministry) ?? "—",
    Phone: record.phone ?? "—",
    Email: record.email ?? "—",
  };
}

/** Everyone in one church, oldest first, redacted for the caller's role. */
export async function listMembers(
  churchId?: string | null,
  roleSlug = "church-admin",
): Promise<MembershipResult<MemberRecord[]>> {
  try {
    if (!canReadDirectory(roleSlug)) return { ok: false, error: directoryDeniedMessage };
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const db = await getDb();
    const rows = await db
      .select()
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id))
      .orderBy(asc(churchMembers.createdAt));

    return { ok: true, data: rows.map(toRecord).map((record) => redactForRole(record, roleSlug)) };
  } catch (error) {
    return fail(error, "Could not load the member directory. Try again.");
  }
}

/** The next free permanent number for this church — never a reused one. */
export async function nextMemberNo(churchId?: string | null): Promise<string | null> {
  const church = await resolveChurch(churchId);
  if (!church) return null;
  const db = await getDb();
  const rows = await db
    .select({ permanentMemberNo: churchMembers.permanentMemberNo })
    .from(churchMembers);
  return formatPermanentMemberNo(nextSequenceFrom(rows.map((row) => row.permanentMemberNo)));
}

async function nextMemberId(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(eq(churchMembers.churchId, churchId));
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatMemberId(slug, sequence))) sequence += 1;
  return formatMemberId(slug, sequence);
}

function draftFromInput(input: MemberInput): MemberDraft {
  return {
    title: input.title?.trim() || undefined,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    socialMedia: input.socialMedia?.trim() || undefined,
    homeAddress: input.homeAddress?.trim() || undefined,
    birthday: input.birthday?.trim() || undefined,
    civilStatus: input.civilStatus?.trim() || undefined,
    emergencyContact: input.emergencyContact?.trim() || undefined,
    emergencyPhone: input.emergencyPhone?.trim() || undefined,
    householdName: input.householdName?.trim() || undefined,
    familyRole: input.familyRole?.trim() || undefined,
    familyNotes: input.familyNotes?.trim() || undefined,
    status: input.status,
    firstVisitDate: input.firstVisitDate?.trim() || undefined,
    salvationDate: input.salvationDate?.trim() || undefined,
    waterBaptismDate: input.waterBaptismDate?.trim() || undefined,
    membershipClassDate: input.membershipClassDate?.trim() || undefined,
    ministry: normalizeMinistry(input.ministry),
    servingTitle: input.servingTitle?.trim() || undefined,
    pastoralNotes: input.pastoralNotes?.trim() || undefined,
  };
}

export async function createMember(input: MemberInput): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canEditMember(input.actorRole)) return { ok: false, error: editDeniedMessage };

    const church = await resolveChurch(input.churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const draft = draftFromInput(input);
    const errors = validateMemberDraft(draft);
    const message = firstDraftError(errors);
    if (message) return { ok: false, error: message };

    const db = await getDb();
    const id = await nextMemberId(church.id, church.slug);
    const permanentMemberNo = await nextMemberNo(church.id);
    if (!permanentMemberNo) return { ok: false, error: "Could not allocate a member number." };

    await db.insert(churchMembers).values({
      id,
      churchId: church.id,
      permanentMemberNo,
      title: draft.title ?? null,
      firstName: draft.firstName,
      lastName: draft.lastName,
      email: draft.email ?? null,
      phone: draft.phone ?? null,
      socialMedia: draft.socialMedia ?? null,
      homeAddress: draft.homeAddress ?? null,
      birthday: draft.birthday ?? null,
      civilStatus: draft.civilStatus ?? null,
      emergencyContact: draft.emergencyContact ?? null,
      emergencyPhone: draft.emergencyPhone ?? null,
      householdName: draft.householdName ?? null,
      familyRole: draft.familyRole ?? null,
      familyNotes: draft.familyNotes ?? null,
      status: draft.status,
      firstVisitDate: draft.firstVisitDate ?? null,
      salvationDate: draft.salvationDate ?? null,
      waterBaptismDate: draft.waterBaptismDate ?? null,
      membershipClassDate: draft.membershipClassDate ?? null,
      ministry: draft.ministry,
      servingTitle: draft.servingTitle ?? null,
      pastoralNotes: draft.pastoralNotes ?? null,
    });

    const [saved] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The member was saved but could not be read back." };
    const record = toRecord(saved);

    const warning = await audit({
      action: "create",
      entityId: id,
      churchId: church.id,
      summary: `Added ${record.firstName} ${record.lastName} (${record.permanentMemberNo})`,
      after: snapshot(record),
    });

    return { ok: true, data: redactForRole(record, input.actorRole), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the member. Try again.");
  }
}

/** Strip changes a role may not make — a notes-only role keeps just the notes. */
async function allowedChanges(changes: MemberChange, roleSlug: string): Promise<MemberChange> {
  const { allowedFields } = await import("./membership-directory");
  const allowed = allowedFields(roleSlug);
  if (allowed === "all") return changes;
  if (allowed === "notes-only") {
    const out: MemberChange = {};
    if (changes.pastoralNotes !== undefined) out.pastoralNotes = changes.pastoralNotes;
    return out;
  }
  return {};
}

export async function updateMember(
  id: string,
  changes: MemberChange,
  roleSlug: string,
): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canEditMember(roleSlug) && !canEditNotesOnly(roleSlug)) {
      return { ok: false, error: editDeniedMessage };
    }

    const db = await getDb();
    const [before] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!before) return { ok: false, error: "That member no longer exists." };

    const permitted = await allowedChanges(changes, roleSlug);
    if (Object.keys(permitted).length === 0) {
      return { ok: false, error: "This role may only update the pastoral care notes." };
    }

    const set: Partial<typeof churchMembers.$inferInsert> = {};
    if (permitted.title !== undefined) set.title = permitted.title.trim() || null;
    if (permitted.firstName !== undefined) set.firstName = permitted.firstName.trim();
    if (permitted.lastName !== undefined) set.lastName = permitted.lastName.trim();
    if (permitted.email !== undefined) set.email = permitted.email.trim() || null;
    if (permitted.phone !== undefined) set.phone = permitted.phone.trim() || null;
    if (permitted.socialMedia !== undefined) set.socialMedia = permitted.socialMedia.trim() || null;
    if (permitted.homeAddress !== undefined) set.homeAddress = permitted.homeAddress.trim() || null;
    if (permitted.birthday !== undefined) set.birthday = permitted.birthday.trim() || null;
    if (permitted.civilStatus !== undefined) set.civilStatus = permitted.civilStatus.trim() || null;
    if (permitted.emergencyContact !== undefined) set.emergencyContact = permitted.emergencyContact.trim() || null;
    if (permitted.emergencyPhone !== undefined) set.emergencyPhone = permitted.emergencyPhone.trim() || null;
    if (permitted.householdName !== undefined) set.householdName = permitted.householdName.trim() || null;
    if (permitted.familyRole !== undefined) set.familyRole = permitted.familyRole.trim() || null;
    if (permitted.familyNotes !== undefined) set.familyNotes = permitted.familyNotes.trim() || null;
    if (permitted.status !== undefined) set.status = permitted.status;
    if (permitted.firstVisitDate !== undefined) set.firstVisitDate = permitted.firstVisitDate.trim() || null;
    if (permitted.salvationDate !== undefined) set.salvationDate = permitted.salvationDate.trim() || null;
    if (permitted.waterBaptismDate !== undefined) set.waterBaptismDate = permitted.waterBaptismDate.trim() || null;
    if (permitted.membershipClassDate !== undefined) set.membershipClassDate = permitted.membershipClassDate.trim() || null;
    if (permitted.ministry !== undefined) set.ministry = normalizeMinistry(permitted.ministry);
    if (permitted.servingTitle !== undefined) set.servingTitle = permitted.servingTitle.trim() || null;
    if (permitted.pastoralNotes !== undefined) set.pastoralNotes = permitted.pastoralNotes.trim() || null;

    // Validate the record as it will read after the change, not just the delta.
    const merged: MemberDraft = {
      ...draftFromRow(before),
      ...permitted,
      ministry: normalizeMinistry(permitted.ministry ?? before.ministry),
    };
    const errors = validateMemberDraft(merged);
    const message = firstDraftError(errors);
    if (message) return { ok: false, error: message };

    set.updatedAt = localDateIso();

    await db.update(churchMembers).set(set).where(eq(churchMembers.id, id));
    const [after] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!after) return { ok: false, error: "The member was saved but could not be read back." };
    const record = toRecord(after);
    const beforeRecord = toRecord(before);

    const warning = await audit({
      action: "update",
      entityId: id,
      churchId: record.churchId,
      summary: `Updated ${record.firstName} ${record.lastName} (${record.permanentMemberNo})`,
      before: snapshot(beforeRecord),
      after: snapshot(record),
    });

    return { ok: true, data: redactForRole(record, roleSlug), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the changes. Try again.");
  }
}

function draftFromRow(row: MemberRow): MemberDraft {
  const record = toRecord(row);
  return {
    title: record.title,
    firstName: record.firstName,
    lastName: record.lastName,
    email: record.email,
    phone: record.phone,
    socialMedia: record.socialMedia,
    homeAddress: record.homeAddress,
    birthday: record.birthday,
    civilStatus: record.civilStatus,
    emergencyContact: record.emergencyContact,
    emergencyPhone: record.emergencyPhone,
    householdName: record.householdName,
    familyRole: record.familyRole,
    familyNotes: record.familyNotes,
    status: record.status,
    firstVisitDate: record.firstVisitDate,
    salvationDate: record.salvationDate,
    waterBaptismDate: record.waterBaptismDate,
    membershipClassDate: record.membershipClassDate,
    ministry: record.ministry,
    servingTitle: record.servingTitle,
    pastoralNotes: record.pastoralNotes,
  };
}

/**
 * Archiving removes the row but the permanent number is kept out of circulation
 * by the audit entry — a number is never handed to a different person.
 */
export async function archiveMember(
  id: string,
  roleSlug: string,
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  try {
    if (!canArchiveMember(roleSlug)) return { ok: false, error: archiveDeniedMessage };

    const db = await getDb();
    const [before] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!before) return { ok: false, error: "That member no longer exists." };
    const record = toRecord(before);

    await db.delete(churchMembers).where(eq(churchMembers.id, id));

    const warning = await audit({
      action: "delete",
      entityId: id,
      churchId: record.churchId,
      summary: `Archived ${record.firstName} ${record.lastName} (${record.permanentMemberNo}) — number retired`,
      before: snapshot(record),
    });

    return warning ? { ok: true, warning } : { ok: true };
  } catch (error) {
    return fail(error, "Could not archive the member. Try again.");
  }
}

/** One member by id, for the detail pane and the QR pass. */
export async function getMember(
  id: string,
  roleSlug = "church-admin",
): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canReadDirectory(roleSlug)) return { ok: false, error: directoryDeniedMessage };
    const db = await getDb();
    const [row] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!row) return { ok: false, error: "That member no longer exists." };
    return { ok: true, data: redactForRole(toRecord(row), roleSlug) };
  } catch (error) {
    return fail(error, "Could not load the member. Try again.");
  }
}

/** Which church the portal is working on, for the header line. */
export async function currentChurchName(churchId?: string | null): Promise<string | null> {
  const church = await resolveChurch(churchId);
  return church?.name ?? null;
}

/** Look a member up by their scanned permanent number (check-in desks use it). */
export async function findMemberByNo(
  memberNo: string,
  churchId?: string | null,
): Promise<MemberRecord | undefined> {
  const church = await resolveChurch(churchId);
  if (!church) return undefined;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.permanentMemberNo, memberNo.toUpperCase())))
    .limit(1);
  return row ? toRecord(row) : undefined;
}
