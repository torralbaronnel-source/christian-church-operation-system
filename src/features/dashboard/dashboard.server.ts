import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchEvents, churchMembers, churches, eventCheckins, financeTransactions } from "@/lib/schema";
import { localDateIso } from "@/features/membership/membership-directory";
import { weekStartOf } from "@/features/membership/attendance-history-directory";
import {
  careRows,
  givingMonths,
  growthOf,
  ministrySpread,
  monthWindow,
  presentInWeek,
  thisAndLastWeek,
  upcomingEvents,
  weeklyAttendance,
  type CareRow,
  type DashboardCheckin,
  type DashboardMember,
  type Growth,
  type MonthPoint,
  type UpcomingEvent,
  type WeekPoint,
} from "./dashboard-directory";

/**
 * One read for the whole first screen.
 *
 * A dashboard that asks ten times is the reason dashboards feel slow, so every
 * figure here comes from this one function, each query filtered by the church
 * the session already resolved. Nothing is loaded from a request body.
 *
 * Finance is optional and decided by the caller's own permission, so a church
 * secretary without the books grant still gets a usable page instead of an
 * empty one or a refusal.
 */

export type DashboardSnapshot = {
  churchId: string;
  churchName: string;
  today: string;
  members: { total: number; active: number; newConverts: number; serving: number };
  attendance: { thisWeek: number; lastWeek: number; growth: Growth; series: WeekPoint[] };
  /**
   * Whether this church has ever recorded a check-in.
   *
   * Without it, a church that has just started using the system would be told
   * every single member "needs a visit", because nobody has been marked present
   * yet. That is not an absence, it is an empty register.
   */
  attendanceRecorded: boolean;
  /** The people a pastor should call, longest absence first. */
  care: CareRow[];
  /** How many the roll actually holds, so the panel can say "showing 6 of 14". */
  careTotal: number;
  events: UpcomingEvent[];
  ministries: { name: string; count: number }[];
  giving: { months: MonthPoint[]; thisMonthMinor: number; lastMonthMinor: number } | null;
};

const memberCap = 3000;
const checkinWindowWeeks = 8;

export async function dashboardSnapshot(
  churchId: string,
  options: { includeFinance?: boolean; today?: string } = {},
): Promise<DashboardSnapshot> {
  const today = options.today ?? localDateIso();
  const db = await getDb();

  const [church] = await db
    .select({ name: churches.name })
    .from(churches)
    .where(eq(churches.id, churchId))
    .limit(1);

  const roll = await db
    .select({
      id: churchMembers.id,
      permanentMemberNo: churchMembers.permanentMemberNo,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      status: churchMembers.status,
      ministry: churchMembers.ministry,
    })
    .from(churchMembers)
    .where(eq(churchMembers.churchId, churchId))
    .limit(memberCap);
  const members: DashboardMember[] = roll;

  // One row per member: the newest check-in. This is what makes "who needs a
  // visit" a single query instead of one query per person.
  const lastPerMember = await db
    .select({
      memberNo: eventCheckins.memberNo,
      lastAt: sql<string | null>`max(${eventCheckins.checkedInAt})`,
    })
    .from(eventCheckins)
    .where(eq(eventCheckins.churchId, churchId))
    .groupBy(eventCheckins.memberNo);
  const lastSeen: Record<string, string> = {};
  for (const row of lastPerMember) {
    if (row.lastAt) lastSeen[row.memberNo.toUpperCase()] = row.lastAt;
  }

  // The weekly strip only needs the window it draws.
  const windowStart = new Date(`${weekStartOf(today)}T00:00:00`);
  windowStart.setDate(windowStart.getDate() - (checkinWindowWeeks - 1) * 7);
  const recentCheckins: DashboardCheckin[] = await db
    .select({ memberNo: eventCheckins.memberNo, memberName: eventCheckins.memberName, checkedInAt: eventCheckins.checkedInAt })
    .from(eventCheckins)
    .where(
      and(
        eq(eventCheckins.churchId, churchId),
        gte(eventCheckins.checkedInAt, localDateIso(windowStart)),
      ),
    );

  const upcoming = await db
    .select({
      id: churchEvents.id,
      title: churchEvents.title,
      eventDate: churchEvents.eventDate,
      startsAt: churchEvents.startsAt,
      location: churchEvents.location,
    })
    .from(churchEvents)
    .where(
      and(
        eq(churchEvents.churchId, churchId),
        gte(churchEvents.eventDate, today),
        isNull(churchEvents.archivedAt),
      ),
    )
    .orderBy(asc(churchEvents.eventDate))
    .limit(4);

  const allCare = careRows(members, lastSeen, today, members.length);
  const { thisWeek, lastWeek } = thisAndLastWeek(today);

  let giving: DashboardSnapshot["giving"] = null;
  if (options.includeFinance) {
    const from = monthWindow(5, today).start;
    const money = await db
      .select({
        kind: financeTransactions.kind,
        amountMinor: financeTransactions.amountMinor,
        occurredAt: financeTransactions.occurredAt,
        status: financeTransactions.status,
        sourceType: financeTransactions.sourceType,
      })
      .from(financeTransactions)
      .where(
        and(eq(financeTransactions.churchId, churchId), gte(financeTransactions.occurredAt, from)),
      )
      .limit(5000);
    const months = givingMonths(money, 6, today);
    giving = {
      months,
      thisMonthMinor: months[months.length - 1]?.incomeMinor ?? 0,
      lastMonthMinor: months[months.length - 2]?.incomeMinor ?? 0,
    };
  }

  const thisWeekCount = presentInWeek(recentCheckins, thisWeek);
  const lastWeekCount = presentInWeek(recentCheckins, lastWeek);
  // Any check-in at all, ever: the difference between "nobody came" and "we have
  // not started marking people yet".
  const attendanceRecorded = lastPerMember.length > 0;

  return {
    churchId,
    churchName: church?.name ?? "Your church",
    today,
    attendanceRecorded,
    members: {
      total: members.filter((member) => member.status !== "archived").length,
      active: members.filter((member) => member.status === "active").length,
      newConverts: members.filter((member) => member.status === "new_convert").length,
      serving: members.filter((member) => member.status !== "archived" && Boolean((member.ministry ?? "").trim())).length,
    },
    attendance: {
      thisWeek: thisWeekCount,
      lastWeek: lastWeekCount,
      growth: growthOf(thisWeekCount, lastWeekCount),
      series: weeklyAttendance(recentCheckins, today, checkinWindowWeeks),
    },
    care: attendanceRecorded ? allCare.slice(0, 6) : [],
    careTotal: attendanceRecorded ? allCare.length : 0,
    events: upcomingEvents(upcoming, today, 4),
    ministries: ministrySpread(members, 5),
    giving,
  };
}
