import { inactivityWindowStart, localDateIso } from "./membership-directory";

/**
 * How active one person is, worked out from their own check-ins.
 *
 * The roll already had a last-seen date and an "Inactive Members" tab, but a
 * pastor opening one record could not tell a faithful weekly attender from
 * somebody who came twice last year. This turns the check-in rows into an
 * answer a pastor can read, in the same words the tab uses.
 *
 * Every rule here is pure so the number on screen is the number a test proves.
 */

export type AttendanceVisit = {
  /** ISO timestamp written by the desk (`event_checkins.checked_in_at`). */
  at: string;
  eventTitle?: string | undefined;
  method?: string | undefined;
};

/** How often the person is actually in church. */
export type AttendanceStanding = "regular" | "occasional" | "fading" | "lapsed" | "never";

export type AttendanceWeek = {
  /** Monday of the week this column stands for, as a plain date. */
  weekStart: string;
  /** True when at least one check-in landed in that week. */
  present: boolean;
};

export type AttendanceSummary = {
  standing: AttendanceStanding;
  /** One plain sentence a pastor can act on. */
  headline: string;
  /** The supporting line: what the numbers were counted from. */
  detail: string;
  /** Visits recorded in total, all time. */
  total: number;
  /** Visits recorded this calendar year. */
  thisYear: number;
  lastPresentAt: string | null;
  daysSinceLast: number | null;
  /** Weeks since the last visit, whole weeks. */
  weeksSinceLast: number | null;
  /** Of the weeks looked at, how many had a visit. */
  weeksPresent: number;
  /** How many weeks were actually looked at (never more than the member's age). */
  weeksObserved: number;
  /** Oldest first, so a strip reads left to right like a calendar page. */
  strip: AttendanceWeek[];
};

/** How many weeks the profile strip shows. */
export const attendanceWindowWeeks = 12;

/** A plain date (YYYY-MM-DD) from a timestamp or a Date. */
function plainDate(value: string | Date): string {
  if (value instanceof Date) return localDateIso(value);
  return value.slice(0, 10);
}

/** Whole days from one plain date to another; negative when the second is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = new Date(`${plainDate(from)}T00:00:00`);
  const b = new Date(`${plainDate(to)}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** The Monday of the week a date falls in. Weeks start on Monday. */
export function weekStartOf(iso: string): string {
  const date = new Date(`${plainDate(iso)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return plainDate(iso);
  const weekday = date.getDay(); // 0 = Sunday
  const back = weekday === 0 ? 6 : weekday - 1;
  date.setDate(date.getDate() - back);
  return localDateIso(date);
}

/** The last `weeks` week starts, oldest first, ending with the week `today` is in. */
export function recentWeekStarts(today: string = localDateIso(), weeks = attendanceWindowWeeks): string[] {
  const start = weekStartOf(today);
  const out: string[] = [];
  for (let back = Math.max(1, weeks) - 1; back >= 0; back -= 1) {
    const date = new Date(`${start}T00:00:00`);
    date.setDate(date.getDate() - back * 7);
    out.push(localDateIso(date));
  }
  return out;
}

/** "today", "yesterday", "5 days ago", "3 weeks ago", "4 months ago". */
export function plainAge(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) {
    const weeks = Math.round(days / 7);
    return `${weeks} weeks ago`;
  }
  const months = Math.round(days / 30);
  return `${months} months ago`;
}

/**
 * The single entry point: the whole answer for one person.
 *
 * `joinedAt` is optional but matters. A member who joined three weeks ago has
 * not "missed" the nine weeks before that, so the strip is clamped to the week
 * they joined. Without it the profile would call a new convert lapsed, which is
 * exactly the person a church most wants to keep.
 */
export function summarizeAttendance(
  visits: readonly AttendanceVisit[],
  today: string = localDateIso(),
  weeks = attendanceWindowWeeks,
  joinedAt?: string | null,
): AttendanceSummary {
  const clean = visits
    .filter((visit) => /^\d{4}-\d{2}-\d{2}/.test(visit.at))
    .slice()
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  const weekStarts = recentWeekStarts(today, weeks);
  const observedFrom = joinedAt ? weekStartOf(joinedAt) : weekStarts[0]!;
  const observed = weekStarts.filter((start) => start >= observedFrom);

  const presentWeeks = new Set(clean.map((visit) => weekStartOf(visit.at)));
  const strip: AttendanceWeek[] = observed.map((weekStart) => ({
    weekStart,
    present: presentWeeks.has(weekStart),
  }));
  const weeksPresent = strip.filter((week) => week.present).length;
  const weeksObserved = Math.max(0, strip.length);

  const thisYear = today.slice(0, 4);
  const visitsThisYear = clean.filter((visit) => plainDate(visit.at).slice(0, 4) === thisYear).length;

  if (clean.length === 0) {
    return {
      standing: "never",
      headline: "No attendance recorded yet.",
      detail: "The check-in desk has never marked this person present.",
      total: 0,
      thisYear: 0,
      lastPresentAt: null,
      daysSinceLast: null,
      weeksSinceLast: null,
      weeksPresent: 0,
      weeksObserved,
      strip,
    };
  }

  const last = clean[0]!.at;
  const lastDay = plainDate(last);
  const daysSinceLast = Math.max(0, daysBetween(lastDay, today));
  const weeksSinceLast = Math.floor(daysSinceLast / 7);

  // The same three-month window the "Inactive Members" tab uses, so a person the
  // tab calls inactive is never described as anything friendlier on their own
  // record — and the other way round.
  const lapsedSince = inactivityWindowStart(today);

  let standing: AttendanceStanding;
  if (lastDay < lapsedSince) standing = "lapsed";
  else if (weeksSinceLast >= 4) standing = "fading";
  else if (weeksObserved > 0 && weeksPresent * 2 >= weeksObserved) standing = "regular";
  else standing = "occasional";

  const age = plainAge(daysSinceLast);
  const countLine = `${weeksPresent} of the last ${weeksObserved} week${weeksObserved === 1 ? "" : "s"}`;

  let headline: string;
  let detail: string;
  switch (standing) {
    case "lapsed":
      headline = `Last in church ${age} — over three months ago.`;
      detail = `${countLine}. This is the same window the Inactive Members tab uses, so a member who needs a visit shows there too.`;
      break;
    case "fading":
      headline = `Last in church ${age}.`;
      detail = `${countLine}. Worth a call before this becomes a long absence.`;
      break;
    case "regular":
      headline = `In church ${age}, and ${weeksPresent} of the last ${weeksObserved} weeks.`;
      detail = `${countLine}. Steady attendance.`;
      break;
    default:
      headline = `Last in church ${age}.`;
      detail = `${countLine}. Comes now and then rather than every week.`;
      break;
  }

  return {
    standing,
    headline,
    detail,
    total: clean.length,
    thisYear: visitsThisYear,
    lastPresentAt: last,
    daysSinceLast,
    weeksSinceLast,
    weeksPresent,
    weeksObserved,
    strip,
  };
}

/** The tone a standing is drawn in. Red is reserved for a real absence. */
export function standingTone(standing: AttendanceStanding): "good" | "neutral" | "warn" | "alert" {
  switch (standing) {
    case "regular":
      return "good";
    case "occasional":
      return "neutral";
    case "fading":
    case "never":
      return "warn";
    default:
      return "alert";
  }
}

/** A short word for the strip's own label. */
export const standingLabels: Record<AttendanceStanding, string> = {
  regular: "Regular",
  occasional: "Occasional",
  fading: "Fading",
  lapsed: "Not attending",
  never: "Never recorded",
};
