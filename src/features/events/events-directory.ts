// Pure types and helpers for the Schedule Event + Attendance modules.
//
// Same rule as the other *-directory.ts modules: no database, no React — only
// types, constants and small pure functions. That keeps the two rules that
// matter testable on their own:
//   1. only a Church Admin (or Senior Pastor) may schedule an event;
//   2. once the event's date has passed, nobody may check anyone in.
import { sampleRoles, type PermissionLevel } from "@/lib/roles-directory";
import type { AttendanceStatus } from "@/features/membership/member-identity-directory";
// The desk labels a check-in with the same words the rest of the app uses, so
// there is one place to change "Visitor".
export { attendanceStatusLabels } from "@/features/membership/member-identity-directory";

export const attendanceMethods = ["qr-scan", "manual"] as const;
export type AttendanceMethod = (typeof attendanceMethods)[number];

export const attendanceMethodLabels: Record<AttendanceMethod, string> = {
  "qr-scan": "QR Scan",
  manual: "Manual Search",
};

/** An event as the events page sees it. */
export type EventRecord = {
  id: string; // evt_<slug>_<nn>
  churchId: string;
  title: string;
  description?: string | undefined;
  location: string;
  /** YYYY-MM-DD — the calendar day the event happens. */
  eventDate: string;
  startsAt?: string | undefined; // HH:MM
  endsAt?: string | undefined; // HH:MM
  ministry?: string | undefined;
  capacity?: number | undefined;
  status: "open" | "completed";
  checkinCount: number;
  /** A stored picture of the event, printed at the top of its card. */
  coverImageUrl?: string | undefined;
  /** The long story shown on the public calendar. */
  body?: string | undefined;
  /** Set once the event has retired from the schedule. */
  archivedAt?: string | undefined;
  createdAt?: string | undefined;
};

/**
 * How full the room is, as a whole percent, or `null` when no target was set.
 *
 * A bar is only honest when there is a ceiling to measure against, so an event
 * without a capacity gets no bar at all instead of a made-up one.
 */
export function fillPercent(
  present: number,
  capacity: number | undefined,
): number | null {
  if (!capacity || capacity <= 0) return null;
  if (present <= 0) return 0;
  const share = Math.round((present / capacity) * 100);
  // Never draw past its own track: 14 of 10 people is still a full bar.
  return Math.min(100, Math.max(0, share));
}

/** Who the roll says should be here, minus who actually arrived. */
export type RosterEntry = {
  memberNo: string;
  name: string;
  ministry?: string | undefined;
  /** The church whose roll this entry belongs to, when the roll spans churches. */
  churchId?: string | undefined;
  /** The same church's name, for a row that has to say which one it is. */
  church?: string | undefined;
};

/**
 * The people still missing from an event.
 *
 * The normal answer is everybody on the roll who has no check-in row yet, so a
 * pastor can act on the number instead of guessing. Two deliberate limits keep
 * it cheap and sane:
 *   - only active members are chased, because a transferred or inactive member
 *     is not a follow-up case;
 *   - names cannot repeat, so two people spelled the same both still show.
 * `limit` caps the list because the count beside it carries the true total.
 */
export function missingFromRoll(
  roll: readonly RosterEntry[],
  checkins: readonly {
    memberNo: string;
    churchId?: string | undefined;
    memberChurchId?: string | undefined;
  }[],
  limit = 40,
): { missing: RosterEntry[]; total: number } {
  // A shared roll can hold two churches' `CCOS-2026-00001`, so a number alone is
  // no longer an identity. A roll entry that names its church is matched by both
  // parts, and the check-in says which roll its person came from - so a sister
  // church's identical number never counts as this church's person, and a
  // daughter member present at the mother church's service still leaves the
  // missing list.
  const present = new Set<string>();
  for (const entry of checkins) {
    const no = entry.memberNo.trim().toUpperCase();
    if (!no) continue;
    present.add(no);
    // The roll the person came from, not the church that ran the event: a
    // daughter member marked present at the mother church's service is on her
    // own roll, and matching by the event's church would leave her missing.
    const church = (entry.memberChurchId ?? entry.churchId ?? "").trim();
    if (church) present.add(`${church}::${no}`);
  }
  // A roll entry that knows its church is matched by both parts only, so it can
  // never be counted present by another church's identical number. An entry with
  // no church (a single-church roll) keeps the plain number, as before.
  const isPresent = (person: RosterEntry): boolean => {
    const no = person.memberNo.trim().toUpperCase();
    if (!no) return false;
    const church = (person.churchId ?? "").trim();
    return present.has(church ? `${church}::${no}` : no);
  };
  const keyOf = (person: RosterEntry): string => {
    const no = person.memberNo.trim().toUpperCase();
    const church = (person.churchId ?? "").trim();
    return church ? `${church}::${no}` : no;
  };
  const seen = new Set<string>();
  const missing: RosterEntry[] = [];
  for (const person of roll) {
    const key = keyOf(person);
    if (!person.memberNo.trim() || seen.has(key) || isPresent(person)) continue;
    seen.add(key);
    missing.push(person);
    if (missing.length >= limit) break;
  }
  // Past the cap we stop collecting, so the true total is counted separately
  // rather than inferred from the trimmed list.
  if (missing.length >= limit) {
    const rest = roll.filter((person) => person.memberNo.trim() && !isPresent(person));
    const unique = new Set(rest.map((person) => keyOf(person)));
    return { missing, total: unique.size };
  }
  return { missing, total: missing.length };
}

/** Headcount per ministry, busiest first, so the split is readable. */
export function headcountByMinistry(
  checkins: readonly { ministry?: string | undefined }[],
): { ministry: string; present: number }[] {
  const tally = new Map<string, number>();
  for (const entry of checkins) {
    const key = entry.ministry?.trim() || "No ministry";
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return [...tally.entries()]
    .map(([ministry, present]) => ({ ministry, present }))
    .sort((a, b) => b.present - a.present || a.ministry.localeCompare(b.ministry));
}

/** One member marked present at one event. */
export type CheckinRecord = {
  id: string; // chk_<slug>_<nn>
  eventId: string;
  /** The church that ran the event. Two churches may use the same member number. */
  churchId: string;
  /**
   * The roll the person was found on. Usually the same church that ran the
   * event, but at a shared service a daughter-church member keeps her own roll
   * and her own number — so this, not `churchId`, decides who is present.
   */
  memberChurchId?: string | undefined;
  memberNo: string;
  memberName: string;
  /**
   * `member` when the person stands on a roll this church may read, `visitor`
   * when they turned up holding a permanent pass from another church. A guest
   * is present for the service and is never one of this church's members.
   */
  attendanceStatus?: AttendanceStatus | undefined;
  ministry?: string | undefined;
  method: AttendanceMethod;
  checkedInAt: string;
  markedByRole: string;
};

export type EventInput = {
  churchId?: string | null | undefined;
  title: string;
  description?: string | undefined;
  location: string;
  eventDate: string;
  startsAt?: string | undefined;
  endsAt?: string | undefined;
  ministry?: string | undefined;
  capacity?: number | null | undefined;
  /** A picture already uploaded to the church's storage, or blank. */
  coverImageUrl?: string | undefined;
  /** The long story for the landing page; `description` is the one-liner. */
  body?: string | undefined;
  createdByRole: string;
};

/** One event plus its present list, as the check-in desk reads it. */
export type AttendanceSnapshot = {
  event?: EventRecord | undefined;
  checkins: CheckinRecord[];
  churchId?: string | undefined;
};

export type CheckinInput = {
  eventId: string;
  /** Raw QR payload, a typed member number, or a typed member name. */
  memberRef: string;
  memberName?: string | undefined;
  ministry?: string | undefined;
  method: AttendanceMethod;
  actorRole: string;
  churchId?: string | null | undefined;
};

export type EventChange = {
  title?: string | undefined;
  description?: string | undefined;
  location?: string | undefined;
  eventDate?: string | undefined;
  startsAt?: string | undefined;
  endsAt?: string | undefined;
  ministry?: string | undefined;
  capacity?: number | null;
  coverImageUrl?: string | undefined;
  body?: string | undefined;
};

export function formatEventId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  return `evt_${clean}_${String(seq).padStart(2, "0")}`;
}

export function formatCheckinId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 26);
  return `chk_${clean}_${String(seq).padStart(3, "0")}`;
}

/** Today's date in the church's own local time, as YYYY-MM-DD. */
export function localDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime());
}

/** Upcoming, happening today, or already in the past. */
export function eventStatusOf(
  event: Pick<EventRecord, "eventDate">,
  today: string = localDateIso(),
): "upcoming" | "today" | "completed" {
  if (event.eventDate === today) return "today";
  return event.eventDate < today ? "completed" : "upcoming";
}

/**
 * The late-event rule. Check-in stays open all through the event's own day and
 * closes once that date has passed — so an usher can never check somebody in
 * for an event that is already over.
 */
export function checkinOpen(
  event: { eventDate: string; status: string },
  today: string = localDateIso(),
): boolean {
  return event.status === "open" && event.eventDate >= today;
}

export const checkinClosedMessage =
  "Check-in is closed: this event's date has already passed.";

/**
 * The one switch that opens and closes an event's check-in desk.
 *
 * Closing is not the end of an event: an usher who locked the desk by mistake
 * must be able to hand the card back, so the switch reads both ways. A date
 * that has already passed is the only case where it cannot be reopened, and it
 * says so instead of looking broken.
 */
export function checkinToggle(
  event: { eventDate: string; status: string },
  today: string = localDateIso(),
): {
  open: boolean;
  canToggle: boolean;
  switchLabel: string;
  stateLabel: string;
  hint: string;
} {
  const open = event.status === "open";
  const expired = event.eventDate < today;

  if (expired) {
    return {
      open,
      canToggle: false,
      switchLabel: "Check-in is closed",
      stateLabel: "Closed",
      hint: "This event's date has passed, so it cannot be reopened.",
    };
  }

  return {
    open,
    canToggle: true,
    switchLabel: open ? "Check-in is open" : "Check-in is closed",
    stateLabel: open ? "Open" : "Closed",
    hint: open
      ? "Ushers can scan passes and check people in."
      : "Nobody can be checked in until you switch it back on.",
  };
}

export const eventFilters = ["all", "upcoming", "today", "completed"] as const;
export type EventFilter = (typeof eventFilters)[number];

export const eventFilterLabels: Record<EventFilter, string> = {
  all: "All events",
  upcoming: "Upcoming",
  today: "Today",
  completed: "Completed",
};

export function filterEvents<T extends EventRecord>(
  events: T[],
  query: string,
  filter: EventFilter,
  today: string = localDateIso(),
): T[] {
  const needle = query.trim().toLowerCase();
  return events.filter((event) => {
    const status = eventStatusOf(event, today);
    if (filter === "completed" && status !== "completed") return false;
    if (filter === "today" && status !== "today") return false;
    if (filter === "upcoming" && status !== "upcoming") return false;
    if (!needle) return true;
    return `${event.title} ${event.location} ${event.ministry ?? ""} ${event.description ?? ""}`
      .toLowerCase()
      .includes(needle);
  });
}

export function eventCounts(events: EventRecord[], today: string = localDateIso()) {
  return {
    all: events.length,
    upcoming: events.filter((event) => eventStatusOf(event, today) === "upcoming").length,
    today: events.filter((event) => eventStatusOf(event, today) === "today").length,
    completed: events.filter((event) => eventStatusOf(event, today) === "completed").length,
  };
}

/* ── Permissions ─────────────────────────────────────────────────────────── */

/**
 * Roles that can stand at the check-in desk. `usher` is not in the shared
 * role catalog because it holds no module permission except Attendance, so it
 * is defined here alongside the rule it belongs to.
 */
export const actingRoles = [
  { id: "usher", name: "Ushers" },
  { id: "church-admin", name: "Church Admin" },
  { id: "senior-pastor", name: "Senior Pastor" },
  { id: "associate-pastor", name: "Associate Pastor" },
  { id: "ministry-leader", name: "Department Head" },
] as const;

function permissionOf(roleSlug: string, moduleId: string): PermissionLevel {
  const role = sampleRoles.find((entry) => entry.id === roleSlug);
  return role?.permissions[moduleId] ?? { read: false, write: false, delete: false };
}

/** Scheduling is reserved for Church Admins and Senior Pastors. */
export function canCreateEvent(roleSlug: string): boolean {
  return permissionOf(roleSlug, "events").write;
}

/** Anyone granted write on the Attendance module — ushers included. */
export function canMarkAttendance(roleSlug: string): boolean {
  if (roleSlug === "usher") return true;
  return permissionOf(roleSlug, "attendance").write;
}

export function canReadEvents(roleSlug: string): boolean {
  return permissionOf(roleSlug, "events").read;
}

export function roleLabel(roleSlug: string): string {
  return actingRoles.find((entry) => entry.id === roleSlug)?.name ?? roleSlug;
}

export const scheduleDeniedMessage =
  "Only a Church Admin or Senior Pastor can schedule an event.";

export const attendanceDeniedMessage =
  "This role does not have Attendance permission. Ask a Church Admin for access.";

/* ── Member lookup + QR payloads ─────────────────────────────────────────── */

/** The permanent member number, e.g. CCOS-2026-0001. */
const memberNoPattern = /CCOS-\d{4}-\d{4,5}/i;

/**
 * Pull a member number out of whatever the scanner read. A member QR may carry
 * the bare number, a deep link (`ccos://member/CCOS-2026-0001`) or a JSON blob,
 * so the number itself is matched rather than the wrapper.
 */
export function parseMemberScan(payload: string): string | undefined {
  const match = payload.match(memberNoPattern);
  return match ? match[0].toUpperCase() : undefined;
}

/** Human-readable helpers used by the cards and the present list. */
export function formatEventDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

export function formatTimeRange(startsAt?: string, endsAt?: string): string {
  if (!startsAt && !endsAt) return "Time to be announced";
  const to12h = (value: string) => {
    const [hourText, minute = "00"] = value.split(":");
    const hour = Number(hourText);
    if (Number.isNaN(hour)) return value;
    const suffix = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${hour12}:${minute} ${suffix}`;
  };
  if (startsAt && endsAt) return `${to12h(startsAt)} – ${to12h(endsAt)}`;
  return to12h(startsAt ?? endsAt ?? "");
}

export function formatCheckinTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
}

/** Move a YYYY-MM-DD date by a number of whole days. */
export function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  date.setDate(date.getDate() + days);
  return localDateIso(date);
}

/** Days until the event; negative means it is already past. */
export function daysUntil(eventDate: string, today: string = localDateIso()): number {
  const one = new Date(`${eventDate}T00:00:00`).getTime();
  const other = new Date(`${today}T00:00:00`).getTime();
  return Math.round((one - other) / 86_400_000);
}

/**
 * How long an event stays on the schedule after its own day.
 *
 * Thirty days, on the church's own clock: a Sunday service that happened last
 * month stops cluttering the list, and its row is retired rather than rewritten
 * — the attendance recorded against it is evidence and is never deleted.
 */
export const archiveAfterDays = 30;

/**
 * Whether an event has earned its place in the archive.
 *
 * Compared on calendar days, not hours, so an event on the 1st is archived on
 * the 31st whatever time of day the sweep happens to run.
 */
export function archivedAfter(
  event: Pick<EventRecord, "eventDate">,
  today: string = localDateIso(),
): boolean {
  return daysUntil(event.eventDate, today) < -archiveAfterDays;
}

/** The sentence the calendar shows about retired events. */
export const archiveNotice =
  "Events older than 30 days leave the schedule. Their attendance stays on record.";

/* ── Card poster pieces ──────────────────────────────────────────────────── */

export type DateChip = { month: string; day: string; weekday: string };

/**
 * The few letters a card prints over its photo: `NOV`, `29`, `SUN`.
 *
 * Three separate values rather than one formatted sentence, so the chip can
 * be laid out as a calendar tab — month above, day large beneath — without the
 * card having to slice a locale string apart.
 */
export function dateChip(iso: string): DateChip {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return { month: "", day: "", weekday: "" };
  return {
    month: date.toLocaleDateString("en-PH", { month: "short" }).toUpperCase(),
    day: String(date.getDate()),
    weekday: date.toLocaleDateString("en-PH", { weekday: "short" }).toUpperCase(),
  };
}

/* ── The attendance hub: the events board ──────────────────────────────── */

/**
 * How an event's attendance stands, in words an usher can act on.
 *
 * The order matters: an event that has not happened yet cannot be "nobody came",
 * and an event that is over cannot be "waiting". One label per event, decided
 * here, so the board and any future report agree on the same wording.
 */
export type AttendanceState =
  | "empty-roll"
  | "not-started"
  | "nobody-yet"
  | "in-progress"
  | "full"
  | "past";

export function attendanceStateOf(
  event: Pick<EventRecord, "eventDate" | "capacity">,
  present: number,
  rollTotal: number,
  today: string = localDateIso(),
): AttendanceState {
  if (rollTotal <= 0) return "empty-roll";
  const status = eventStatusOf(event, today);
  if (status === "upcoming") return "not-started";
  if (status === "completed") return present > 0 ? "past" : "nobody-yet";
  // Today: it is happening, so the only question is how it is going.
  if (present === 0) return "nobody-yet";
  if (event.capacity && event.capacity > 0 && present >= event.capacity) return "full";
  return "in-progress";
}

export const attendanceStateLabels: Record<AttendanceState, string> = {
  "empty-roll": "No members on the roll yet",
  "not-started": "Not started",
  "nobody-yet": "Nobody checked in",
  "in-progress": "Check-in in progress",
  "full": "Room is full",
  past: "Event is over",
};

/**
 * The events a hub shows first: today's, then the soonest upcoming, then the
 * most recent past. Returning them sorted rather than filtered means the board
 * reads as a queue — the top of the list is the one an usher should open.
 */
export function attendanceQueue<T extends EventRecord>(
  events: readonly T[],
  today: string = localDateIso(),
): { today: T[]; upcoming: T[]; past: T[] } {
  const live: T[] = [];
  const next: T[] = [];
  const over: T[] = [];
  for (const event of events) {
    const status = eventStatusOf(event, today);
    if (status === "today") live.push(event);
    else if (status === "upcoming") next.push(event);
    else over.push(event);
  }
  next.sort((a, b) => a.eventDate.localeCompare(b.eventDate) || sortByStart(a, b));
  live.sort((a, b) => sortByStart(a, b));
  // Most recent past first: the last service is the one anyone asks about.
  over.sort((a, b) => b.eventDate.localeCompare(a.eventDate) || sortByStart(a, b));
  return { today: live, upcoming: next, past: over };
}

function sortByStart(a: EventRecord, b: EventRecord): number {
  return (a.startsAt ?? "").localeCompare(b.startsAt ?? "");
}

/**
 * What the desk should offer a church that has never taken attendance.
 *
 * An empty board with a "pick an event" sentence is a dead end. The first visit
 * is the only chance to explain what this page is for, so the hub answers with a
 * short promise and the one useful action instead of a blank panel.
 */
export function emptyBoardMessage(events: readonly EventRecord[]): {
  heading: string;
  body: string;
  actionLabel: string;
} {
  if (events.length === 0) {
    return {
      heading: "This page is where attendance is taken",
      body: "Schedule an event first. The moment one exists, it appears here with its own register, headcount and follow-up list.",
      actionLabel: "Schedule an event",
    };
  }
  return {
    heading: "Nothing to take attendance for right now",
    body: "Every event on the schedule has already been retired. Schedule the next service and it will wait here on its day.",
    actionLabel: "Schedule an event",
  };
}

export type CapacityFill = { percent: number; full: boolean; label: string };

/**
 * How full an event is, as a percentage for the thin meter on the card.
 *
 * Undefined when the event has no target capacity: a bar with no ceiling would
 * claim more than the church actually promised. Over-filling is clamped to 100
 * so a busy event never draws past its own track.
 */
export function capacityFill(checkinCount: number, capacity?: number | undefined): CapacityFill | undefined {
  if (!capacity || capacity <= 0) return undefined;
  const percent = Math.min(100, Math.round((checkinCount / capacity) * 100));
  return {
    percent,
    full: checkinCount >= capacity,
    label: `${checkinCount} of ${capacity}`,
  };
}
