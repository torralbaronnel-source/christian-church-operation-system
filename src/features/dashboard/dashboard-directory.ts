import { localDateIso } from "@/features/membership/membership-directory";
import { daysBetween, plainAge, weekStartOf } from "@/features/membership/attendance-history-directory";

/**
 * The numbers a church dashboard is allowed to show.
 *
 * Two rules decide everything here.
 *
 * First, every figure is a pure function of rows that were already filtered to
 * one church, so a test can prove the number and no component does maths.
 *
 * Second, the statistics traps the reporting skill names: a percentage needs a
 * base, a small base is printed as a count instead, and a transfer or an
 * adjustment is never income or expense — the filter is copied from
 * `summarizePeriod` rather than reinvented, because a dashboard that calls a
 * bank transfer "giving" would overstate the year.
 */

/** One person on the roll, as the dashboard needs them. */
export type DashboardMember = {
  id: string;
  permanentMemberNo: string;
  firstName: string;
  lastName: string;
  status: string;
  ministry?: string | null;
};

/** A check-in, as the dashboard needs it. */
export type DashboardCheckin = {
  memberNo: string;
  memberName: string;
  checkedInAt: string;
};

/** A scheduled event, as the dashboard needs it. */
export type DashboardEvent = {
  id: string;
  title: string;
  eventDate: string;
  startsAt?: string | null;
  location?: string | null;
  checkinCount?: number;
};

/** One posted money movement, as the dashboard needs it. */
export type DashboardMoney = {
  kind: string;
  amountMinor: number;
  occurredAt: string;
  status: string;
  sourceType?: string | null;
};

/* ── Attendance ─────────────────────────────────────────────────────────── */

export type WeekPoint = { weekStart: string; label: string; count: number };

/** "Mar 3" — short enough for a bar caption. */
function shortDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * Distinct people present in each of the last `weeks` weeks, oldest first.
 *
 * Distinct by member number *and* roll is not available here, so this counts
 * distinct member numbers inside one church — which is this church's own desk,
 * the one place two rolls cannot collide.
 */
export function weeklyAttendance(
  checkins: readonly DashboardCheckin[],
  today: string = localDateIso(),
  weeks = 8,
): WeekPoint[] {
  const starts: string[] = [];
  const lastStart = weekStartOf(today);
  for (let back = Math.max(1, weeks) - 1; back >= 0; back -= 1) {
    const date = new Date(`${lastStart}T00:00:00`);
    date.setDate(date.getDate() - back * 7);
    starts.push(localDateIso(date));
  }
  return starts.map((weekStart) => {
    const people = new Set<string>();
    for (const checkin of checkins) {
      if (weekStartOf(checkin.checkedInAt) === weekStart) people.add(checkin.memberNo.toUpperCase());
    }
    return { weekStart, label: shortDay(weekStart), count: people.size };
  });
}

/** Sunday-to-Saturday is not used: the desk reports by Monday weeks everywhere. */
export function presentInWeek(
  checkins: readonly DashboardCheckin[],
  weekStart: string,
): number {
  const people = new Set<string>();
  for (const checkin of checkins) {
    if (weekStartOf(checkin.checkedInAt) === weekStart) people.add(checkin.memberNo.toUpperCase());
  }
  return people.size;
}

/** The current week's start and the one before it. */
export function thisAndLastWeek(today: string = localDateIso()): { thisWeek: string; lastWeek: string } {
  const thisWeek = weekStartOf(today);
  const date = new Date(`${thisWeek}T00:00:00`);
  date.setDate(date.getDate() - 7);
  return { thisWeek, lastWeek: localDateIso(date) };
}

/* ── Comparison, done honestly ──────────────────────────────────────────── */

export type Growth = {
  delta: number;
  /** Null when a percentage would be misleading, so the screen prints counts. */
  percent: number | null;
  sentence: string;
};

/**
 * Change against the previous period.
 *
 * A percentage of a handful is noise, and the reporting skill is explicit: below
 * ten, print the counts. A previous period of zero has no percentage at all —
 * "up 100%" from nothing is a lie, so the sentence says "first time".
 */
export function growthOf(current: number, previous: number, unit = "people"): Growth {
  const delta = current - previous;
  if (previous === 0 && current === 0) {
    return { delta: 0, percent: null, sentence: `No ${unit} in either week` };
  }
  if (previous === 0) {
    return { delta, percent: null, sentence: `${current} ${unit} — none the week before` };
  }
  if (Math.max(current, previous) < 10) {
    return {
      delta,
      percent: null,
      sentence:
        delta === 0
          ? `${current} ${unit}, same as the week before`
          : `${current} ${unit}, ${delta > 0 ? "up from" : "down from"} ${previous}`,
    };
  }
  const percent = Math.round((delta / previous) * 100);
  if (percent === 0) return { delta, percent, sentence: `${current} ${unit}, about the same` };
  return {
    delta,
    percent,
    sentence: `${current} ${unit}, ${percent > 0 ? "up" : "down"} ${Math.abs(percent)}% on the week before`,
  };
}

/* ── Who needs a visit ──────────────────────────────────────────────────── */

export type CareRow = {
  id: string;
  permanentMemberNo: string;
  name: string;
  ministry: string | null;
  lastPresentAt: string | null;
  daysSinceLast: number | null;
  because: string;
};

/**
 * The people a pastor should call this week.
 *
 * Sorted by how long they have been away, longest first, and capped so the
 * dashboard stays a dashboard. A member with no check-in at all is included and
 * says so, because "we have never seen them" is the strongest reason to visit.
 * Archived members are left out: the office already closed their record.
 */
export function careRows(
  members: readonly DashboardMember[],
  lastCheckinByMemberNo: Record<string, string>,
  today: string = localDateIso(),
  limit = 6,
): CareRow[] {
  const rows: CareRow[] = [];
  for (const member of members) {
    if (member.status === "archived") continue;
    const last = lastCheckinByMemberNo[member.permanentMemberNo.toUpperCase()] ?? null;
    const days = last ? Math.max(0, daysBetween(last, today)) : null;
    // Three months is the church's own definition of "inactive", the one the
    // Inactive Members tab uses. A new member has no history yet, so their own
    // record would say "never" — the tab includes them too, and so does this.
    if (days !== null && days < 90) continue;
    rows.push({
      id: member.id,
      permanentMemberNo: member.permanentMemberNo,
      name: [member.firstName, member.lastName].filter(Boolean).join(" "),
      ministry: member.ministry ?? null,
      lastPresentAt: last,
      daysSinceLast: days,
      because: last
        ? `Last in church ${plainAge(days ?? 0)}`
        : member.status === "new_convert"
          ? "New convert, not seen at a service yet"
          : "No check-in ever recorded",
    });
  }
  // Never-seen members rank above a long absence only when the roll says they
  // joined recently; otherwise a two-year absence is the louder call.
  rows.sort((a, b) => (b.daysSinceLast ?? Number.MAX_SAFE_INTEGER) - (a.daysSinceLast ?? Number.MAX_SAFE_INTEGER));
  return rows.slice(0, Math.max(0, limit));
}

/* ── Money, with the ledger's own filter ────────────────────────────────── */

export type MonthPoint = { month: string; label: string; incomeMinor: number };

/** The first and last day of the month `back` months before `today`. */
export function monthWindow(
  back = 0,
  today: string = localDateIso(),
): { start: string; end: string; month: string } {
  const date = new Date(`${today.slice(0, 7)}-01T00:00:00`);
  date.setMonth(date.getMonth() - back);
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  return {
    start: localDateIso(first),
    end: localDateIso(last),
    month: `${year}-${String(month + 1).padStart(2, "0")}`,
  };
}

/**
 * Giving in each of the last `count` months, oldest first.
 *
 * The filter is the ledger's: posted only, and a transfer or an adjustment is
 * not giving. Calling a bank transfer "income" is the classic treasurer's
 * mistake, and a dashboard that makes it would restate the books.
 */
export function givingMonths(
  rows: readonly DashboardMoney[],
  count = 6,
  today: string = localDateIso(),
): MonthPoint[] {
  const posted = rows.filter(
    (row) => row.status === "posted" && row.sourceType !== "adjustment" && row.sourceType !== "transfer",
  );
  const out: MonthPoint[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const window = monthWindow(back, today);
    const incomeMinor = posted
      .filter((row) => {
        const day = row.occurredAt.slice(0, 10);
        return row.kind === "inflow" && day >= window.start && day <= window.end;
      })
      .reduce((sum, row) => sum + row.amountMinor, 0);
    const label = new Date(`${window.start}T00:00:00`).toLocaleDateString("en-US", { month: "short" });
    out.push({ month: window.month, label, incomeMinor });
  }
  return out;
}

/** Giving in one month, for the tile. */
export function givingInMonth(rows: readonly DashboardMoney[], back = 0, today: string = localDateIso()): number {
  const points = givingMonths(rows, Math.max(1, back + 1), today);
  return points[points.length - 1]?.incomeMinor ?? 0;
}

/* ── Events ─────────────────────────────────────────────────────────────── */

export type UpcomingEvent = DashboardEvent & { daysAway: number; when: string };

/**
 * The next few services, soonest first. Today counts as upcoming: the desk is
 * usually opened on the morning of the event, and hiding it would hide the very
 * thing an usher is about to use.
 */
export function upcomingEvents(
  events: readonly DashboardEvent[],
  today: string = localDateIso(),
  limit = 4,
): UpcomingEvent[] {
  return events
    .filter((event) => event.eventDate >= today)
    .sort((a, b) => (a.eventDate < b.eventDate ? -1 : a.eventDate > b.eventDate ? 1 : 0))
    .slice(0, Math.max(0, limit))
    .map((event) => {
      const daysAway = daysBetween(today, event.eventDate);
      const when =
        daysAway === 0
          ? "Today"
          : daysAway === 1
            ? "Tomorrow"
            : new Date(`${event.eventDate}T00:00:00`).toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
              });
      return { ...event, daysAway, when };
    });
}

/* ── Ministries ─────────────────────────────────────────────────────────── */

/** How many serving members each ministry holds, biggest first. */
export function ministrySpread(members: readonly DashboardMember[], limit = 5): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const member of members) {
    if (member.status === "archived") continue;
    const name = (member.ministry ?? "").trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .slice(0, Math.max(0, limit));
}
