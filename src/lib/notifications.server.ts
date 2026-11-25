// The one way any module reaches a person.
//
// Nothing in the app calls Resend directly any more: a module asks this service
// for a message, and the service decides whether it may be sent, whether it has
// already been sent, whether it waits in a queue or goes out now, and what
// happened afterwards. Two reasons that matters:
//
//   * a queue has no memory of its own. The job row is the message, so a retry
//     re-reads the same words and a delivery that never happened stays visible;
//   * a person's switches live in one place. Muting roster mail once must hold
//     for every module that would have mailed them.

import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { accountProfiles, notificationJobs, notifications } from "@/lib/schema";
import { sendTransactionalEmail } from "@/lib/email.server";
import {
  alsoInApp,
  allowedByPreferences,
  buildDedupeKey,
  canAttempt,
  isDue,
  MAX_DELIVERY_ATTEMPTS,
  nextAttemptAt,
} from "@/lib/notifications-directory";
import { enqueue } from "@/lib/queue.server";

export type NotifyInput = {
  kind: string;
  /** Who receives it. Required for email; omitted for an in-app-only message. */
  to?: string | null | undefined;
  subject: string;
  html: string;
  text?: string | null | undefined;
  churchId?: string | null | undefined;
  personId?: string | null | undefined;
  churchName?: string | null | undefined;
  replyTo?: string | null | undefined;
  /** The parts that make this message unique, for the duplicate guard. */
  dedupe?: (string | number | null | undefined)[];
  /** When the message should not be attempted before this ISO instant. */
  scheduledFor?: string | null | undefined;
  /** A short in-app copy, when the kind also belongs in the inbox. */
  inApp?: { title: string; body?: string | null; actionUrl?: string | null } | undefined;
};

export type NotifyResult = {
  ok: boolean;
  id?: string;
  queued?: boolean;
  skipped?: boolean;
  error?: string;
};

function jobId(): string {
  return `ntj_${crypto.randomUUID()}`;
}

/** Normalise an address once, so a trailing space cannot create a second job. */
function cleanAddress(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * A person's switches for one church.
 *
 * The profile is keyed by church and person, so the same human can keep roster
 * mail in one church and mute it in another.
 */
async function readPreferences(
  churchId: string | null | undefined,
  personId: string | null | undefined,
): Promise<{
  lineupAlerts: boolean;
  eventReminders: boolean;
  givingReceipts: boolean;
} | null> {
  if (!churchId || !personId) return null;
  const db = await getDb();
  const rows = await db
    .select({
      lineupAlerts: accountProfiles.lineupAlerts,
      eventReminders: accountProfiles.eventReminders,
      givingReceipts: accountProfiles.givingReceipts,
    })
    .from(accountProfiles)
    .where(eq(accountProfiles.id, `${churchId}:${personId}`))
    .limit(1);
  return rows[0] ?? null;
}

/** Add a short copy to the person's in-app inbox. */
export async function pushInApp(input: {
  churchId?: string | null | undefined;
  personId?: string | null | undefined;
  kind: string;
  title: string;
  body?: string | null | undefined;
  actionUrl?: string | null | undefined;
}): Promise<void> {
  try {
    const db = await getDb();
    await db.insert(notifications).values({
      id: `ntf_${crypto.randomUUID()}`,
      churchId: input.churchId ?? null,
      personId: input.personId ?? null,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      actionUrl: input.actionUrl ?? null,
    });
  } catch (error) {
    // A missing inbox line must never fail the message that carried it.
    console.error("Could not add the in-app notification:", error);
  }
}

/**
 * Ask for a message to be sent.
 *
 * The order matters: a switched-off kind is recorded and dropped before a job is
 * created, and the duplicate guard runs before the send, so a retried request
 * cannot produce a second email.
 */
export async function notify(input: NotifyInput): Promise<NotifyResult> {
  const to = cleanAddress(input.to);

  // Without a person there is no switch to read, so the message goes through.
  const preferences = await readPreferences(input.churchId, input.personId);
  const allowed = preferences ? allowedByPreferences(input.kind, preferences) : true;

  const id = jobId();
  const dedupeKey =
    input.dedupe && input.dedupe.length > 0
      ? buildDedupeKey(input.kind, input.dedupe)
      : buildDedupeKey(input.kind, [input.churchId, to, input.subject]);

  if (alsoInApp(input.kind) && input.inApp && input.churchId) {
    await pushInApp({
      churchId: input.churchId,
      personId: input.personId ?? null,
      kind: input.kind,
      title: input.inApp.title,
      body: input.inApp.body ?? null,
      actionUrl: input.inApp.actionUrl ?? null,
    });
  }

  if (!input.inApp && !to) {
    return { ok: false, error: "There is no email address to send to." };
  }
  if (!to) {
    // An in-app-only message: the inbox line above is the whole delivery.
    return { ok: true, skipped: true };
  }

  if (!allowed) {
    await recordSkipped({
      id,
      input,
      to,
      dedupeKey,
      reason: "The person turned this kind of message off.",
    });
    return { ok: true, id, skipped: true };
  }

  const db = await getDb();
  try {
    await db.insert(notificationJobs).values({
      id,
      churchId: input.churchId ?? null,
      kind: input.kind,
      channel: "email",
      toAddress: to,
      subject: input.subject,
      html: input.html,
      textBody: input.text ?? null,
      churchName: input.churchName ?? null,
      replyTo: input.replyTo ?? null,
      dedupeKey,
      status: "queued",
      scheduledFor: input.scheduledFor ?? null,
    });
  } catch (error) {
    // The dedupe index refused it: this message already exists, so sending again
    // would be the second copy the guard exists to prevent.
    const existing = await findByDedupeKey(dedupeKey);
    if (existing) return { ok: true, id: existing.id, skipped: existing.status === "sent" };
    console.error("Could not record the notification:", error);
    return { ok: false, error: "The message could not be recorded, so it was not sent." };
  }

  // Behind the queue when there is one; in the request otherwise.
  if (await enqueue({ type: "notification", id })) {
    return { ok: true, id, queued: true };
  }

  const delivered = await deliverNotification(id);
  return { ok: delivered.ok, id, ...(delivered.error ? { error: delivered.error } : {}) };
}

async function recordSkipped(params: {
  id: string;
  input: NotifyInput;
  to: string;
  dedupeKey: string;
  reason: string;
}): Promise<void> {
  try {
    const db = await getDb();
    await db.insert(notificationJobs).values({
      id: params.id,
      churchId: params.input.churchId ?? null,
      kind: params.input.kind,
      channel: "email",
      toAddress: params.to,
      subject: params.input.subject,
      html: params.input.html,
      textBody: params.input.text ?? null,
      churchName: params.input.churchName ?? null,
      replyTo: params.input.replyTo ?? null,
      dedupeKey: params.dedupeKey,
      status: "skipped",
      lastError: params.reason,
    });
  } catch {
    // A duplicate skip row is harmless: the decision is the same either way.
  }
}

async function findByDedupeKey(dedupeKey: string) {
  const db = await getDb();
  const rows = await db
    .select({ id: notificationJobs.id, status: notificationJobs.status })
    .from(notificationJobs)
    .where(eq(notificationJobs.dedupeKey, dedupeKey))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Send one recorded message.
 *
 * A row already marked sent is left alone, so a queue that delivers the same
 * message twice cannot mail twice.
 */
export async function deliverNotification(
  id: string,
): Promise<{ ok: boolean; error?: string; skipped?: boolean }> {
  const db = await getDb();
  const rows = await db.select().from(notificationJobs).where(eq(notificationJobs.id, id)).limit(1);
  const job = rows[0];
  if (!job) return { ok: false, error: "That message is no longer in the queue." };
  if (job.status === "sent" || job.status === "skipped") return { ok: true, skipped: true };
  if (!canAttempt(job.status, job.attempts)) {
    return { ok: false, error: "This message used up its tries." };
  }

  // Claim the row before the network call, so two runners cannot both send it.
  await db
    .update(notificationJobs)
    .set({ status: "sending", attempts: job.attempts + 1, updatedAt: new Date().toISOString() })
    .where(and(eq(notificationJobs.id, id), eq(notificationJobs.status, job.status)));

  const result = await sendTransactionalEmail({
    to: job.toAddress,
    subject: job.subject,
    html: job.html,
    text: job.textBody ?? undefined,
    churchName: job.churchName ?? undefined,
    replyTo: job.replyTo ?? undefined,
  });

  const attempts = job.attempts + 1;
  const now = new Date().toISOString();

  if (result.ok) {
    await db
      .update(notificationJobs)
      .set({
        status: "sent",
        providerId: result.id || null,
        sentAt: now,
        lastError: null,
        scheduledFor: null,
        updatedAt: now,
      })
      .where(eq(notificationJobs.id, id));
    return { ok: true };
  }

  const retryAt = attempts < MAX_DELIVERY_ATTEMPTS ? nextAttemptAt(attempts) : null;
  await db
    .update(notificationJobs)
    .set({
      status: attempts < MAX_DELIVERY_ATTEMPTS ? "queued" : "failed",
      lastError: result.error,
      scheduledFor: retryAt,
      updatedAt: now,
    })
    .where(eq(notificationJobs.id, id));
  return { ok: false, error: result.error };
}

/**
 * Try every message that is due again.
 *
 * Run by the schedule rather than by a request: a mail outage should heal on its
 * own without a person pressing anything.
 */
export async function retryDueNotifications(limit = 25): Promise<{ tried: number; sent: number }> {
  const db = await getDb();
  const now = new Date().toISOString();
  const due = await db
    .select({ id: notificationJobs.id })
    .from(notificationJobs)
    .where(
      and(
        inArray(notificationJobs.status, ["queued", "failed"]),
        sql`${notificationJobs.attempts} < ${MAX_DELIVERY_ATTEMPTS}`,
        or(isNull(notificationJobs.scheduledFor), lte(notificationJobs.scheduledFor, now)),
      ),
    )
    .limit(limit);

  let sent = 0;
  for (const row of due) {
    const result = await deliverNotification(row.id);
    if (result.ok) sent += 1;
  }
  return { tried: due.length, sent };
}

/** How many messages are waiting, failed or sent - for the health dashboard. */
export async function deliveryCounts(): Promise<{
  queued: number;
  failed: number;
  sent: number;
  skipped: number;
}> {
  const db = await getDb();
  const rows = await db
    .select({ status: notificationJobs.status, total: sql<number>`count(*)` })
    .from(notificationJobs)
    .groupBy(notificationJobs.status);
  const counts = { queued: 0, failed: 0, sent: 0, skipped: 0 };
  for (const row of rows) {
    const total = Number(row.total) || 0;
    if (row.status === "queued" || row.status === "sending") counts.queued += total;
    else if (row.status === "failed") counts.failed += total;
    else if (row.status === "sent") counts.sent += total;
    else if (row.status === "skipped") counts.skipped += total;
  }
  return counts;
}

/** The person's inbox, newest first. */
export async function listInAppNotifications(
  churchId: string,
  personId: string,
  limit = 20,
): Promise<
  { id: string; title: string; body: string | null; actionUrl: string | null; readAt: string | null; createdAt: string }[]
> {
  const db = await getDb();
  return db
    .select({
      id: notifications.id,
      title: notifications.title,
      body: notifications.body,
      actionUrl: notifications.actionUrl,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.churchId, churchId),
        or(eq(notifications.personId, personId), isNull(notifications.personId)),
      ),
    )
    .orderBy(sql`${notifications.createdAt} desc`)
    .limit(limit);
}

/** Mark one inbox line read, scoped to the person who owns it. */
export async function markInAppRead(id: string, churchId: string, personId: string): Promise<void> {
  const db = await getDb();
  await db
    .update(notifications)
    .set({ readAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(notifications.id, id),
        eq(notifications.churchId, churchId),
        or(eq(notifications.personId, personId), isNull(notifications.personId)),
      ),
    );
}

/** Whether a message is due, exposed so the retry sweep and tests agree. */
export { isDue };
