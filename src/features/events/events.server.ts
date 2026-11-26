import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchEvents, eventCheckins } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { attendanceDeniedMessage,
  attendanceMethodLabels,
  canCreateEvent,
  canMarkAttendance,
  checkinClosedMessage,
  checkinOpen,
  formatCheckinId,
  formatEventId,
  isIsoDate,
  localDateIso,
  parseMemberScan,
  roleLabel,
  scheduleDeniedMessage,
  type AttendanceMethod,
  type AttendanceSnapshot,
  type CheckinInput,
  type CheckinRecord,
  type EventChange,
  type EventInput,
  type EventRecord,
} from "./events-directory";
import { resolveMemberScan } from "@/features/membership/member-identity.server";
import { tokenFromScan } from "@/features/membership/member-identity-directory";

// Server-only database work for the Schedule Event + Attendance modules.
// Every write appends an audit-log row (best effort: a logging failure never
// loses the saved record). Never import this from a route/component file.

export type EventsResult<T> = { ok: true; data: T; warning?: string } | { ok: false; error: string };

type EventRow = typeof churchEvents.$inferSelect;
type CheckinRow = typeof eventCheckins.$inferSelect;

/** Compare names on letters alone, so titles and punctuation do not matter. */
function looseName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) return { ok: false, error: "That recorded entry already exists." };
  if (/required|must be|Choose|Enter|closed|permission/.test(message)) return { ok: false, error: message };
  return { ok: false, error: fallback };
}

/**
 * The church a request belongs to, resolved by the shared tenant rule: a named
 * church must exist, and every read and write below filters by its id.
 */
async function resolveChurch(churchId?: string | null): Promise<{ id: string; slug: string } | undefined> {
  const { church } = await resolveTenant(churchId);
  return church;
}

async function audit(input: {
  action: "create" | "update" | "delete";
  entity: string;
  entityId: string;
  churchId: string;
  summary: string;
  before?: Record<string, string | null>;
  after?: Record<string, string | null>;
}): Promise<string | undefined> {
  try {
    await writeAudit(input);
    return undefined;
  } catch {
    return "Saved, but the audit log entry could not be written.";
  }
}

function toEvent(row: EventRow, checkinCount: number): EventRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    title: row.title,
    description: row.description ?? undefined,
    location: row.location,
    eventDate: row.eventDate,
    startsAt: row.startsAt ?? undefined,
    endsAt: row.endsAt ?? undefined,
    ministry: row.ministry ?? undefined,
    capacity: row.capacity ?? undefined,
    status: row.status === "completed" ? "completed" : "open",
    checkinCount,
    createdAt: row.createdAt,
  };
}

function toCheckin(row: CheckinRow): CheckinRecord {
  return {
    id: row.id,
    eventId: row.eventId,
    memberNo: row.memberNo,
    memberName: row.memberName,
    ministry: row.ministry ?? undefined,
    method: row.method === "qr-scan" ? "qr-scan" : "manual",
    checkedInAt: row.checkedInAt,
    markedByRole: row.markedByRole,
  };
}

export type EventsSnapshot = {
  churchId?: string | undefined;
  events: EventRecord[];
};
/** Every event for the church, soonest first, with its present count. */
export async function loadEvents(churchId?: string | null): Promise<EventsSnapshot> {
  const church = await resolveChurch(churchId);
  if (!church) return { churchId: undefined, events: [] };

  const db = await getDb();
  const rows = await db
    .select()
    .from(churchEvents)
    .where(eq(churchEvents.churchId, church.id))
    .orderBy(asc(churchEvents.eventDate), asc(churchEvents.startsAt));

  const checkins = await db
    .select({ eventId: eventCheckins.eventId })
    .from(eventCheckins)
    .where(eq(eventCheckins.churchId, church.id));
  const counts = new Map<string, number>();
  for (const row of checkins) counts.set(row.eventId, (counts.get(row.eventId) ?? 0) + 1);

  return {
    churchId: church.id,
    events: rows.map((row) => toEvent(row, counts.get(row.id) ?? 0)),
  };
}

async function nextEventId(slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db.select({ id: churchEvents.id }).from(churchEvents);
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatEventId(slug, sequence))) sequence += 1;
  return formatEventId(slug, sequence);
}

/** Schedule an event. Church Admin (or Senior Pastor) only. */
export async function createEvent(input: EventInput): Promise<EventsResult<EventRecord>> {
  try {
    if (!canCreateEvent(input.createdByRole)) return { ok: false, error: scheduleDeniedMessage };
    if (!input.title.trim()) return { ok: false, error: "Enter an event title." };
    if (!input.location.trim()) return { ok: false, error: "Enter the event location." };
    if (!isIsoDate(input.eventDate)) return { ok: false, error: "Choose a valid event date." };

    const church = await resolveChurch(input.churchId);
    if (!church) return { ok: false, error: "Create a church before scheduling an event." };

    const db = await getDb();
    const id = await nextEventId(church.slug);

    await db.insert(churchEvents).values({
      id,
      churchId: church.id,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      location: input.location.trim(),
      eventDate: input.eventDate,
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      ministry: input.ministry?.trim() || null,
      capacity: input.capacity && input.capacity > 0 ? input.capacity : null,
      createdByRole: input.createdByRole,
      status: "open",
    });

    const [saved] = await db.select().from(churchEvents).where(eq(churchEvents.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The event was saved but could not be read back." };
    const record = toEvent(saved, 0);

    const warning = await audit({
      action: "create",
      entity: "event",
      entityId: id,
      churchId: church.id,
      summary: `Scheduled ${record.title} on ${record.eventDate}`,
      after: {
        title: record.title,
        date: record.eventDate,
        location: record.location,
        ministry: record.ministry ?? null,
        scheduledBy: roleLabel(input.createdByRole),
      },
    });

    return { ok: true, data: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not schedule the event. Try again.");
  }
}

/** Reschedule or edit an event (still Church Admin only). */
export async function updateEvent(
  id: string,
  changes: EventChange,
  actorRole: string,
  churchId?: string | null,
): Promise<EventsResult<EventRecord>> {
  try {
    if (!canCreateEvent(actorRole)) return { ok: false, error: scheduleDeniedMessage };
    const db = await getDb();
    const [before] = await db.select().from(churchEvents).where(eq(churchEvents.id, id)).limit(1);
    if (!before) return { ok: false, error: "That event no longer exists." };
    const church = await resolveChurch(churchId ?? before.churchId);
    if (church && before.churchId !== church.id) return { ok: false, error: otherChurchMessage };

    const set: Partial<typeof churchEvents.$inferInsert> = {};
    if (changes.title !== undefined) {
      if (!changes.title.trim()) return { ok: false, error: "Enter an event title." };
      set.title = changes.title.trim();
    }
    if (changes.location !== undefined) {
      if (!changes.location.trim()) return { ok: false, error: "Enter the event location." };
      set.location = changes.location.trim();
    }
    if (changes.eventDate !== undefined) {
      if (!isIsoDate(changes.eventDate)) return { ok: false, error: "Choose a valid event date." };
      set.eventDate = changes.eventDate;
    }
    if (changes.description !== undefined) set.description = changes.description.trim() || null;
    if (changes.startsAt !== undefined) set.startsAt = changes.startsAt || null;
    if (changes.endsAt !== undefined) set.endsAt = changes.endsAt || null;
    if (changes.ministry !== undefined) set.ministry = changes.ministry.trim() || null;
    if (changes.capacity !== undefined) set.capacity = changes.capacity && changes.capacity > 0 ? changes.capacity : null;

    if (Object.keys(set).length === 0) {
      const count = await checkinCountOf(id);
      return { ok: true, data: toEvent(before, count) };
    }

    await db.update(churchEvents).set(set).where(eq(churchEvents.id, id));
    const [after] = await db.select().from(churchEvents).where(eq(churchEvents.id, id)).limit(1);
    if (!after) return { ok: false, error: "The event was saved but could not be read back." };

    const record = toEvent(after, await checkinCountOf(id));
    const warning = await audit({
      action: "update",
      entity: "event",
      entityId: id,
      churchId: before.churchId,
      summary: `Updated ${record.title}`,
      before: {
        title: before.title,
        date: before.eventDate,
        location: before.location,
        ministry: before.ministry ?? null,
      },
      after: {
        title: record.title,
        date: record.eventDate,
        location: record.location,
        ministry: record.ministry ?? null,
      },
    });

    return { ok: true, data: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the event. Try again.");
  }
}

async function checkinCountOf(eventId: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ id: eventCheckins.id })
    .from(eventCheckins)
    .where(eq(eventCheckins.eventId, eventId));
  return rows.length;
}

/** One event plus its present list, newest check-in first. */
export async function loadAttendance(
  eventId: string,
  churchId?: string | null,
): Promise<AttendanceSnapshot> {
  const church = await resolveChurch(churchId);
  if (!church) return { checkins: [] };

  const db = await getDb();
  const [event] = await db
    .select()
    .from(churchEvents)
    .where(and(eq(churchEvents.id, eventId), eq(churchEvents.churchId, church.id)))
    .limit(1);
  if (!event) return { churchId: church.id, checkins: [] };

  const rows = await db
    .select()
    .from(eventCheckins)
    .where(eq(eventCheckins.eventId, eventId))
    .orderBy(desc(eventCheckins.checkedInAt));

  return { churchId: church.id, event: toEvent(event, rows.length), checkins: rows.map(toCheckin) };
}

export type CheckinResult = EventsResult<CheckinRecord>;
/**
 * Mark one member present.
 *
 * Refused when the role has no Attendance permission, when the event's date has
 * passed (the late-event rule), and when the same member is already present.
 */
export async function markPresent(input: CheckinInput): Promise<EventsResult<CheckinRecord>> {
  try {
    if (!canMarkAttendance(input.actorRole)) return { ok: false, error: attendanceDeniedMessage };

    const church = await resolveChurch(input.churchId);
    if (!church) return { ok: false, error: "Create a church before taking attendance." };

    const db = await getDb();
    const [event] = await db
      .select()
      .from(churchEvents)
      .where(and(eq(churchEvents.id, input.eventId), eq(churchEvents.churchId, church.id)))
      .limit(1);
    if (!event) return { ok: false, error: "That event no longer exists." };
    if (!checkinOpen(event)) return { ok: false, error: checkinClosedMessage };

    // A permanent pass carries a random token, not a number. It is resolved
    // inside this church, so the same "CCOS-2026-00001" in another church can
    // never be marked present here by accident, and a membership is never
    // created on the strength of a scan.
    if (tokenFromScan(input.memberRef)) {
      const scan = await resolveMemberScan(input.memberRef, church.id);
      if (scan.kind !== "matched" || !scan.match) return { ok: false, error: scan.message };
      const memberName = input.memberName?.trim() || scan.match.name;
      const memberNo = scan.match.memberNo;
      return recordCheckin({
        churchId: church.id,
        churchSlug: church.slug,
        event,
        memberNo,
        memberName,
        ministry: input.ministry ?? scan.match.ministry,
        method: input.method,
        actorRole: input.actorRole,
      });
    }

    const memberNo = parseMemberScan(input.memberRef) ?? input.memberRef.trim().toUpperCase();
    if (!memberNo) return { ok: false, error: "Scan a member QR or enter a member number." };
    const memberName = input.memberName?.trim() || memberNo;

    return recordCheckin({
      churchId: church.id,
      churchSlug: church.slug,
      event,
      memberNo,
      memberName,
      ministry: input.ministry,
      method: input.method,
      actorRole: input.actorRole,
    });
  } catch (error) {
    return fail(error, "Could not record the check-in. Try again.");
  }
}

/**
 * Write the check-in once the person and their roll record are settled.
 *
 * Both a typed member number and a scanned permanent pass end here, so the
 * duplicate rule, the id sequence and the audit entry are decided in one place.
 */
async function recordCheckin(args: {
  churchId: string;
  churchSlug: string;
  event: EventRow;
  memberNo: string;
  memberName: string;
  ministry?: string | undefined;
  method: AttendanceMethod;
  actorRole: string;
}): Promise<EventsResult<CheckinRecord>> {
  const { churchId, churchSlug, event, memberNo, memberName, actorRole } = args;
  const db = await getDb();

  const existing = await db
    .select({ id: eventCheckins.id, memberName: eventCheckins.memberName })
    .from(eventCheckins)
    .where(
      and(
        eq(eventCheckins.churchId, churchId),
        eq(eventCheckins.eventId, event.id),
        eq(eventCheckins.memberNo, memberNo),
      ),
    )
    .limit(5);
  // The same permanent number can belong to two different people (sample
  // directory vs saved record), so only block when this person is present.
  if (existing.some((row) => looseName(row.memberName) === looseName(memberName))) {
    return { ok: false, error: `${memberName} is already marked present for this event.` };
  }

  const rows = await db
    .select({ id: eventCheckins.id })
    .from(eventCheckins)
    .where(eq(eventCheckins.churchId, churchId));
  // The old sequence started at rows.length + 1, which reuses an id as soon
  // as any earlier check-in was undone. Parse the highest number instead so a
  // removed row never collides with the next insert.
  let sequence =
    rows.reduce((highest, row) => {
      const tail = Number(row.id.slice(row.id.lastIndexOf("_") + 1));
      return Number.isFinite(tail) && tail > highest ? tail : highest;
    }, 0) + 1;
  while (rows.some((row) => row.id === formatCheckinId(churchSlug, sequence))) sequence += 1;
  const id = formatCheckinId(churchSlug, sequence);

  const checkedInAt = new Date().toISOString();
  await db.insert(eventCheckins).values({
    id,
    churchId,
    eventId: event.id,
    memberNo,
    memberName,
    ministry: args.ministry?.trim() || null,
    method: args.method,
    checkedInAt,
    markedByRole: actorRole,
  });

  const [saved] = await db.select().from(eventCheckins).where(eq(eventCheckins.id, id)).limit(1);
  if (!saved) return { ok: false, error: "The check-in was saved but could not be read back." };
  const record = toCheckin(saved);

  const warning = await audit({
    action: "create",
    entity: "attendance",
    entityId: id,
    churchId,
    summary: `Marked ${memberName} present at ${event.title} (${attendanceMethodLabels[record.method]})`,
    after: {
      event: event.title,
      date: event.eventDate,
      memberNo,
      method: attendanceMethodLabels[record.method],
      markedBy: roleLabel(actorRole),
    },
  });

  return { ok: true, data: record, ...(warning ? { warning } : {}) };
}

/** Undo a check-in that was made by mistake (logged). */
export async function undoCheckin(
  id: string,
  churchId?: string | null,
): Promise<EventsResult<true>> {
  try {
    const db = await getDb();
    const [before] = await db.select().from(eventCheckins).where(eq(eventCheckins.id, id)).limit(1);
    if (!before) return { ok: false, error: "That check-in no longer exists." };
    const church = await resolveChurch(churchId ?? before.churchId);
    if (church && before.churchId !== church.id) return { ok: false, error: otherChurchMessage };

    await db.delete(eventCheckins).where(eq(eventCheckins.id, id));
    const warning = await audit({
      action: "delete",
      entity: "attendance",
      entityId: id,
      churchId: before.churchId,
      summary: `Removed check-in for ${before.memberName}`,
      before: { memberNo: before.memberNo, method: before.method },
    });

    return { ok: true, data: true, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not undo the check-in. Try again.");
  }
}

/** Mark an event completed so its check-in desk closes for good. */
export async function completeEvent(
  id: string,
  actorRole: string,
  churchId?: string | null,
): Promise<EventsResult<EventRecord>> {
  try {
    if (!canCreateEvent(actorRole)) return { ok: false, error: scheduleDeniedMessage };
    const db = await getDb();
    const [before] = await db.select().from(churchEvents).where(eq(churchEvents.id, id)).limit(1);
    if (!before) return { ok: false, error: "That event no longer exists." };
    const church = await resolveChurch(churchId ?? before.churchId);
    if (church && before.churchId !== church.id) return { ok: false, error: otherChurchMessage };

    await db.update(churchEvents).set({ status: "completed" }).where(eq(churchEvents.id, id));
    const [after] = await db.select().from(churchEvents).where(eq(churchEvents.id, id)).limit(1);
    if (!after) return { ok: false, error: "The event was saved but could not be read back." };

    const record = toEvent(after, await checkinCountOf(id));
    const warning = await audit({
      action: "update",
      entity: "event",
      entityId: id,
      churchId: before.churchId,
      summary: `Closed ${record.title}`,
      before: { status: before.status },
      after: { status: after.status },
    });
    return { ok: true, data: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not close the event. Try again.");
  }
}

/**
 * Search the member directory for check-in. Members currently live in the
 * frontend directory rather than a table, so the present-list search is done on
 * the client and this helper only normalises what is typed.
 */
export function normaliseMemberQuery(query: string): string {
  return query.trim().toUpperCase();
}

export const todayIso = localDateIso;
