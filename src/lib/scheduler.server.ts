// One dispatch point for everything the platform does on a clock.
//
// Cloudflare calls the worker once per cron expression, and this decides which
// jobs that expression means. Keeping the mapping in one place is what makes the
// schedule reviewable: `0 8 * * *` means the morning reminders and nothing else,
// whoever reads it.
//
// Every job is wrapped by `runJob`, so a failure is recorded and the next job
// still runs. A schedule that stops on its first error is worse than no schedule.

import { and, eq, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churchAuthThrottle, churchEvents, churchMembers, notificationJobs, notifications, people, platformAuthSessions } from "@/lib/schema";
import { checkHealth, purgeExpiredAuditLogs } from "@/lib/health.server";
import { runJob, recordJobRun } from "@/lib/job-runs.server";
import { notify, pushInApp, retryDueNotifications } from "@/lib/notifications.server";
import { runRetentionForAllChurches } from "@/features/privacy/privacy.server";
import { AUDIT_RETENTION_DAYS } from "@/features/audit-log/audit-directory";

export const SCHEDULED_JOBS = [
  "retention",
  "delivery_retry",
  "cleanup",
  "health",
  "reminders",
  "birthdays",
] as const;

export type ScheduledJob = (typeof SCHEDULED_JOBS)[number];

/**
 * Which jobs a cron expression means.
 *
 * An expression nobody wrote down still gets the health check: an unknown
 * schedule should tell us something rather than run nothing at all.
 */
export function jobsForCron(cron: string): ScheduledJob[] {
  const expression = cron.trim().replace(/\s+/g, " ");
  if (expression === "0 2 1 * *") return ["retention", "delivery_retry"];
  if (expression === "0 3 * * *") return ["delivery_retry", "cleanup", "health"];
  if (expression === "0 8 * * *") return ["reminders", "birthdays"];
  return ["health"];
}

/** Today as YYYY-MM-DD, so date columns compare as text, which is how they are stored. */
function isoDay(offsetDays = 0, now = new Date()): string {
  const date = new Date(now.getTime() + offsetDays * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** The pastors and admins of one church - the people a reminder is worth sending to. */
async function churchLeaders(churchId: string): Promise<{ id: string; fullName: string; email: string }[]> {
  const db = await getDb();
  return db
    .select({ id: people.id, fullName: people.fullName, email: people.email })
    .from(people)
    .where(
      and(
        eq(people.churchId, churchId),
        eq(people.status, "active"),
        sql`${people.roleSlug} in ('church-admin','senior-pastor','associate-pastor')`,
      ),
    );
}

/** Remove records that only exist to expire. */
async function cleanup(): Promise<string> {
  const db = await getDb();
  const nowMs = Date.now();
  const ninetyDaysAgo = new Date(nowMs - 90 * 86_400_000).toISOString();

  const churchSessions = await db
    .delete(churchAuthSessions)
    .where(lt(churchAuthSessions.expiresAt, nowMs));
  const platformSessions = await db
    .delete(platformAuthSessions)
    .where(lt(platformAuthSessions.expiresAt, nowMs));
  // A delivered message is history, not a queue: keeping it forever would make
  // the table the largest thing in the database for no benefit.
  const oldJobs = await db
    .delete(notificationJobs)
    .where(and(eq(notificationJobs.status, "sent"), lt(notificationJobs.sentAt, ninetyDaysAgo)));

  // Counters for sign-in attempts, password guesses and the request limiter. An
  // expired window is only ever read again by the same caller, so a row nobody
  // comes back to would otherwise sit there for good — and the public routes are
  // keyed by caller address, so there are many of them.
  const nowSeconds = Math.floor(nowMs / 1000);
  const spentCounters = await db
    .delete(churchAuthThrottle)
    .where(lt(churchAuthThrottle.expiresAt, nowSeconds));

  // A month after its own day an event leaves the schedule. Done here as well as
  // on load, so a church that never opens the events page is still kept short.
  // The rows are retired, never deleted: their attendance is evidence.
  const { archiveOldEvents } = await import("@/features/events/events.server");
  const archived = await archiveOldEvents();

  return `${churchSessions.rowsAffected ?? 0} expired church session(s), ${platformSessions.rowsAffected ?? 0} platform session(s), ${oldJobs.rowsAffected ?? 0} old message(s) cleared, ${spentCounters.rowsAffected ?? 0} spent counter(s) cleared, ${archived} event(s) archived.`;
}

/** Tell the pastors about services and events in three days. */
async function reminders(): Promise<string> {
  const db = await getDb();
  const target = isoDay(3);
  const rows = await db
    .select({
      id: churchEvents.id,
      churchId: churchEvents.churchId,
      title: churchEvents.title,
      eventDate: churchEvents.eventDate,
    })
    .from(churchEvents)
    .where(and(eq(churchEvents.eventDate, target), eq(churchEvents.status, "active")));

  let sent = 0;
  for (const event of rows) {
    const leaders = await churchLeaders(event.churchId);
    for (const leader of leaders) {
      const result = await notify({
        kind: "event_reminder",
        to: leader.email,
        churchId: event.churchId,
        personId: leader.id,
        subject: `In three days: ${event.title}`,
        html: `<p>Hello ${leader.fullName || "there"},</p><p><strong>${event.title}</strong> is on ${event.eventDate}. The roster and the attendance desk are ready in your portal.</p>`,
        text: `${event.title} is on ${event.eventDate}.`,
        // One reminder per event per person: a re-run the same day sends nothing.
        dedupe: [event.id, leader.id, event.eventDate],
        inApp: { title: `In three days: ${event.title}`, body: event.eventDate },
      });
      if (result.ok && !result.skipped) sent += 1;
    }
  }
  return `${rows.length} event(s) in three days, ${sent} reminder(s) handed to the mail service.`;
}

/**
 * Note today's birthdays in the church inbox.
 *
 * In-app rather than email on purpose: a birthday list is something a pastor
 * reads when they are in the app, and a daily email about it would be the first
 * thing anyone mutes.
 */
async function birthdays(): Promise<string> {
  const db = await getDb();
  const today = isoDay();
  const monthDay = today.slice(5); // MM-DD, which is how a birthday repeats each year

  const rows = await db
    .select({
      id: churchMembers.id,
      churchId: churchMembers.churchId,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
    })
    .from(churchMembers)
    .where(
      and(
        eq(churchMembers.status, "active"),
        sql`substr(${churchMembers.birthday}, 6, 5) = ${monthDay}`,
      ),
    );

  let added = 0;
  for (const member of rows) {
    // A re-run on the same day must not stack the same greeting twice.
    const existing = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.churchId, member.churchId),
          eq(notifications.kind, "birthday_greeting"),
          sql`${notifications.title} = ${`Birthday today: ${member.firstName} ${member.lastName}`}`,
          sql`substr(${notifications.createdAt}, 1, 10) = ${today}`,
        ),
      )
      .limit(1);
    if (existing[0]) continue;

    await pushInApp({
      churchId: member.churchId,
      personId: null,
      kind: "birthday_greeting",
      title: `Birthday today: ${member.firstName} ${member.lastName}`,
      body: "A short message or a call is worth more than a card.",
    });
    added += 1;
  }
  return `${rows.length} birthday(s) today, ${added} noted in the church inbox.`;
}

async function retention(): Promise<string> {
  const report = await runRetentionForAllChurches();
  return `${report.churches} church(es), ${report.visitorNamesCleared} visitor name(s) cleared, ${report.answeredPrayersArchived} prayer need(s) archived, ${report.inactiveMembersDue} inactive member(s) due.`;
}

async function deliveryRetry(): Promise<string> {
  const result = await retryDueNotifications();
  return `${result.tried} message(s) due, ${result.sent} sent.`;
}

async function health(): Promise<string> {
  const status = await checkHealth();
  return `API ${status.status}, database ${status.database}, activity store ${status.activityStore}.`;
}

/**
 * Delete change-trail rows past the retention window (15 days).
 *
 * Runs on every cleanup pass so the trail cannot quietly grow into the largest
 * thing on the activity database. The count comes back in the job detail, so a
 * silent no-op is distinguishable from a real purge.
 */
async function purgeAuditTrail(): Promise<string> {
  const removed = await purgeExpiredAuditLogs();
  return removed === 0
    ? `audit trail within ${AUDIT_RETENTION_DAYS} days, nothing to remove.`
    : `${removed} audit row(s) older than ${AUDIT_RETENTION_DAYS} days removed.`;
}

const WORK: Record<ScheduledJob, () => Promise<string>> = {
  retention,
  delivery_retry: deliveryRetry,
  cleanup: async () => `${await cleanup()} ${await purgeAuditTrail()}`,
  health,
  reminders,
  birthdays,
};

export type ScheduledResult = { job: string; ok: boolean; detail: string };

/** Run every job the expression means, recording each outcome. */
export async function runScheduled(cron: string): Promise<ScheduledResult[]> {
  const results: ScheduledResult[] = [];
  for (const job of jobsForCron(cron)) {
    const outcome = await runJob(job, WORK[job]);
    results.push({ job, ...outcome });
  }
  return results;
}

/** Record that a schedule ran with nothing to do, so silence is still visible. */
export async function recordEmptyRun(job: string, detail: string): Promise<void> {
  await recordJobRun({ job, status: "skipped", detail, startedAt: new Date().toISOString() });
}
