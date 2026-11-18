// Pure types and helpers for the Schedule Event + Attendance modules.
//
// Same rule as the other *-directory.ts modules: no database, no React — only
// types, constants and small pure functions. That keeps the two rules that
// matter testable on their own:
//   1. only a Church Admin (or Senior Pastor) may schedule an event;
//   2. once the event's date has passed, nobody may check anyone in.
import { sampleRoles, type PermissionLevel } from "@/lib/roles-directory";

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
  createdAt?: string | undefined;
};

/** One member marked present at one event. */
export type CheckinRecord = {
  id: string; // chk_<slug>_<nn>
  eventId: string;
  memberNo: string;
  memberName: string;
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
  { id: "usher", name: "Usher" },
  { id: "church-admin", name: "Church Administrator" },
  { id: "senior-pastor", name: "Senior Pastor" },
  { id: "ministry-leader", name: "Ministry Leader" },
  { id: "finance-officer", name: "Finance Officer" },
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

/** Days until the event; negative means it is already past. */
export function daysUntil(eventDate: string, today: string = localDateIso()): number {
  const one = new Date(`${eventDate}T00:00:00`).getTime();
  const other = new Date(`${today}T00:00:00`).getTime();
  return Math.round((one - other) / 86_400_000);
}
