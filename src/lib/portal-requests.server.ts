import { and, desc, eq, gte } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchPortalRequests, churches } from "./schema";
import { createChurch } from "./churches.server";
import { platformDomain } from "./platform-domain";
import { PLATFORM_SUPPORT_ADDRESS, emailConfigured, sendTransactionalEmail } from "./email.server";
import {
  buildPortalRequestAlertEmail,
  buildPortalRequestDeclinedEmail,
  buildPortalRequestReceivedEmail,
  portalRequestAlertSubject,
  portalRequestDeclinedSubject,
  portalRequestReceivedSubject,
} from "./email-templates";
import {
  formatPhilippinePhone,
  modulesForApproval,
  parsePriorityModules,
  portalRequestStatuses,
  portalUrlForSlug,
  slugApplicationVerdict,
  type PortalRequestRecord,
  type PortalRequestStatus,
} from "./portal-requests-directory";
import { writeAudit } from "@/features/audit-log/audit.server";
import { stepsWarning, type ProvisionStep } from "./provisioning-steps";
import type { ChurchRecord } from "./church-directory";

// Server-only work for church portal applications.
//
// Two doors into the same table: the public one (a pastor on the website) and the
// console one (a platform developer reviewing). Nothing here trusts the caller —
// the API layer asks for a staff session before touching the console functions,
// and the public function is rate-limited and slug-checked on its own.

/** Three applications per address per ten minutes, as the specification asks. */
const RATE_WINDOW_MINUTES = 10;
const RATE_MAX_PER_WINDOW = 3;

type Row = typeof churchPortalRequests.$inferSelect;

export type PortalSubmissionInput = {
  churchName: string;
  desiredSlug: string;
  denominationOrNetwork?: string | undefined;
  city: string;
  province: string;
  requesterFullName: string;
  requesterRole: string;
  requesterEmail: string;
  requesterPhone: string;
  approxCongregationSize: string;
  currentSystemUsed?: string | undefined;
  requestReason: string;
  targetLaunchDate?: string | undefined;
  priorityModules?: string[] | undefined;
  /** The honeypot: a person never fills this in, a bot fills every box. */
  website?: string | undefined;
};

export type PortalSubmissionMeta = {
  ip?: string | undefined;
  userAgent?: string | undefined;
};

export type PortalSubmissionResult =
  | { ok: true; request: PortalRequestRecord; mailed: boolean; note?: string }
  | { ok: false; error: string };

export type PortalReviewResult =
  | { ok: true; request: PortalRequestRecord; warning?: string }
  | { ok: false; error: string };

export type PortalApprovalResult =
  | {
      ok: true;
      request: PortalRequestRecord;
      church: ChurchRecord;
      steps?: ProvisionStep[];
      warning?: string;
    }
  | { ok: false; error: string };

function toStatus(value: string): PortalRequestStatus {
  return (portalRequestStatuses as readonly string[]).includes(value)
    ? (value as PortalRequestStatus)
    : "pending";
}

function toRecord(row: Row): PortalRequestRecord {
  return {
    id: row.id,
    churchName: row.churchName,
    desiredSlug: row.desiredSlug,
    portalUrl: portalUrlForSlug(row.desiredSlug),
    denominationOrNetwork: row.denominationOrNetwork ?? undefined,
    city: row.city,
    province: row.province,
    country: row.country,
    requesterFullName: row.requesterFullName,
    requesterRole: row.requesterRole,
    requesterEmail: row.requesterEmail,
    requesterPhone: row.requesterPhone,
    approxCongregationSize: row.approxCongregationSize,
    currentSystemUsed: row.currentSystemUsed ?? undefined,
    requestReason: row.requestReason,
    targetLaunchDate: row.targetLaunchDate ?? undefined,
    priorityModules: parsePriorityModules(row.priorityModules),
    status: toStatus(row.status),
    reviewedBy: row.reviewedBy ?? undefined,
    reviewedAt: row.reviewedAt ?? undefined,
    reviewerNotes: row.reviewerNotes ?? undefined,
    rejectionReason: row.rejectionReason ?? undefined,
    provisionedChurchId: row.provisionedChurchId ?? undefined,
    provisionedAt: row.provisionedAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** `2026-12-18 04:31:00`, the shape SQLite's `current_timestamp` writes. */
function sqlTimestamp(when: Date): string {
  return when.toISOString().slice(0, 19).replace("T", " ");
}

function newRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function consoleUrlFor(id: string): string {
  return `https://${platformDomain()}/dev?section=requests&request=${encodeURIComponent(id)}`;
}

/** Every application, newest first. The console filters and searches locally. */
export async function listPortalRequests(): Promise<PortalRequestRecord[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(churchPortalRequests)
    .orderBy(desc(churchPortalRequests.createdAt));
  return rows.map(toRecord);
}

/** One application, or null when the id is unknown. */
export async function getPortalRequest(id: string): Promise<PortalRequestRecord | null> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(churchPortalRequests)
    .where(eq(churchPortalRequests.id, id))
    .limit(1);
  return row ? toRecord(row) : null;
}

/**
 * Take an application from the public form.
 *
 * The checks run in the order a caller can act on them: the address first (so a
 * pastor is not asked to fix the form twice), then the honeypot, then the rate
 * limit. A duplicate waiting in the queue is refused with a sentence that says so
 * rather than silently writing a second row a reviewer would have to reconcile.
 */
export async function submitPortalRequest(
  input: PortalSubmissionInput,
  meta: PortalSubmissionMeta = {},
): Promise<PortalSubmissionResult> {
  const db = await getDb();

  if ((input.website ?? "").trim()) {
    return { ok: false, error: "That submission looked automated, so it was not sent." };
  }

  const taken = (await db.select({ slug: churches.slug }).from(churches)).map((row) => row.slug);
  const verdict = slugApplicationVerdict(input.desiredSlug, taken);
  if (!verdict.ok) return { ok: false, error: verdict.message };

  const waiting = await db
    .select({ id: churchPortalRequests.id })
    .from(churchPortalRequests)
    .where(
      and(
        eq(churchPortalRequests.desiredSlug, verdict.slug),
        eq(churchPortalRequests.status, "pending"),
      ),
    )
    .limit(1);
  if (waiting.length > 0) {
    return {
      ok: false,
      error: `"${verdict.slug}" already has a request waiting for review. Reply to the email we sent instead of sending another.`,
    };
  }

  const ip = (meta.ip ?? "").trim();
  if (ip) {
    const cutoff = sqlTimestamp(new Date(Date.now() - RATE_WINDOW_MINUTES * 60_000));
    const recent = await db
      .select({ id: churchPortalRequests.id })
      .from(churchPortalRequests)
      .where(
        and(
          eq(churchPortalRequests.ipAddress, ip),
          gte(churchPortalRequests.createdAt, cutoff),
        ),
      );
    if (recent.length >= RATE_MAX_PER_WINDOW) {
      return {
        ok: false,
        error: `Too many requests from this address. Try again in ${RATE_WINDOW_MINUTES} minutes.`,
      };
    }
  }

  const id = newRequestId();
  const email = input.requesterEmail.trim().toLowerCase();
  const row: typeof churchPortalRequests.$inferInsert = {
    id,
    churchName: input.churchName.trim(),
    desiredSlug: verdict.slug,
    denominationOrNetwork: input.denominationOrNetwork?.trim() || null,
    city: input.city.trim(),
    province: input.province.trim(),
    country: "Philippines",
    requesterFullName: input.requesterFullName.trim(),
    requesterRole: input.requesterRole.trim(),
    requesterEmail: email,
    requesterPhone: input.requesterPhone.trim(),
    approxCongregationSize: input.approxCongregationSize.trim(),
    currentSystemUsed: input.currentSystemUsed?.trim() || null,
    requestReason: input.requestReason.trim(),
    targetLaunchDate: input.targetLaunchDate?.trim() || null,
    priorityModules: JSON.stringify(input.priorityModules ?? []),
    status: "pending",
    ipAddress: ip || null,
    userAgent: (meta.userAgent ?? "").slice(0, 400) || null,
    createdAt: sqlTimestamp(new Date()),
    updatedAt: sqlTimestamp(new Date()),
  };

  await db.insert(churchPortalRequests).values(row);
  const saved = await getPortalRequest(id);
  if (!saved) return { ok: false, error: "The request was saved but could not be read back." };

  await writeAudit({
    action: "create",
    entity: "portal-request",
    entityId: id,
    summary: `Church portal requested: ${row.churchName} (${verdict.slug})`,
  }).catch(() => undefined);

  // The pastor's confirmation is the one that must not be silent; the internal
  // nudge is best effort. Either failing never loses the request itself.
  let mailed = true;
  const notes: string[] = [];
  if (!emailConfigured()) {
    mailed = false;
    notes.push("email is not configured");
  } else {
    const received = await sendTransactionalEmail({
      to: email,
      subject: portalRequestReceivedSubject(row.churchName),
      html: buildPortalRequestReceivedEmail({
        churchName: row.churchName,
        requesterName: row.requesterFullName,
        portalUrl: portalUrlForSlug(verdict.slug),
        requestId: id,
        supportUrl: PLATFORM_SUPPORT_ADDRESS,
      }),
      churchName: row.churchName,
    });
    if (!received.ok) {
      mailed = false;
      notes.push(`no confirmation email — ${received.error}`);
    }
    await sendTransactionalEmail({
      to: PLATFORM_SUPPORT_ADDRESS,
      subject: portalRequestAlertSubject({ churchName: row.churchName, slug: verdict.slug }),
      html: buildPortalRequestAlertEmail({
        churchName: row.churchName,
        slug: verdict.slug,
        requesterName: row.requesterFullName,
        requesterRole: row.requesterRole,
        requesterEmail: email,
        requesterPhone: formatPhilippinePhone(row.requesterPhone),
        location: `${row.city}, ${row.province}`,
        congregationSize: row.approxCongregationSize,
        requestId: id,
        consoleUrl: consoleUrlFor(id),
      }),
      churchName: "CCOS",
    }).catch(() => undefined);
  }

  return {
    ok: true,
    request: saved,
    mailed,
    ...(notes.length > 0 ? { note: notes.join("; ") } : {}),
  };
}

/**
 * Move an application between the waiting states and record the operator's notes.
 *
 * Refuses to reopen a provisioned request: that tenant exists, so marking it
 * "pending" would put a live church back in the queue.
 */
export async function reviewPortalRequest(
  id: string,
  changes: {
    status?: "pending" | "under_review" | "approved" | undefined;
    reviewerNotes?: string | null | undefined;
    reviewedBy?: string | undefined;
  },
): Promise<PortalReviewResult> {
  const current = await getPortalRequest(id);
  if (!current) return { ok: false, error: "That request no longer exists." };
  if (current.status === "provisioned") {
    return { ok: false, error: "That request is already provisioned, so it cannot be moved back." };
  }

  const db = await getDb();
  const set: Partial<typeof churchPortalRequests.$inferInsert> = {
    updatedAt: sqlTimestamp(new Date()),
    reviewedAt: sqlTimestamp(new Date()),
    reviewedBy: changes.reviewedBy ?? current.reviewedBy ?? null,
  };
  if (changes.status !== undefined) set.status = changes.status;
  if (changes.reviewerNotes !== undefined) set.reviewerNotes = changes.reviewerNotes?.trim() || null;

  await db.update(churchPortalRequests).set(set).where(eq(churchPortalRequests.id, id));
  const saved = await getPortalRequest(id);
  if (!saved) return { ok: false, error: "The change was saved but could not be read back." };

  await writeAudit({
    action: "update",
    entity: "portal-request",
    entityId: id,
    summary: `Portal request ${saved.status.replace("_", " ")}: ${saved.churchName}`,
  }).catch(() => undefined);

  return { ok: true, request: saved };
}

/** Decline an application, keeping the reason inside the console and optionally mailing it. */
export async function rejectPortalRequest(
  id: string,
  input: { reason: string; notify: boolean; reviewedBy?: string | undefined },
): Promise<PortalReviewResult> {
  const current = await getPortalRequest(id);
  if (!current) return { ok: false, error: "That request no longer exists." };
  if (current.status === "provisioned") {
    return { ok: false, error: "That church is already live, so the request cannot be declined." };
  }
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: "Say why the request is being declined." };

  const db = await getDb();
  await db
    .update(churchPortalRequests)
    .set({
      status: "rejected",
      rejectionReason: reason,
      reviewedAt: sqlTimestamp(new Date()),
      reviewedBy: input.reviewedBy ?? current.reviewedBy ?? null,
      updatedAt: sqlTimestamp(new Date()),
    })
    .where(eq(churchPortalRequests.id, id));

  const saved = await getPortalRequest(id);
  if (!saved) return { ok: false, error: "The change was saved but could not be read back." };

  await writeAudit({
    action: "update",
    entity: "portal-request",
    entityId: id,
    summary: `Portal request declined: ${saved.churchName} — ${reason}`,
  }).catch(() => undefined);

  let warning: string | undefined;
  if (input.notify) {
    const mail = await sendTransactionalEmail({
      to: saved.requesterEmail,
      subject: portalRequestDeclinedSubject(saved.churchName),
      html: buildPortalRequestDeclinedEmail({
        churchName: saved.churchName,
        requesterName: saved.requesterFullName,
        reason,
        supportUrl: PLATFORM_SUPPORT_ADDRESS,
      }),
      churchName: saved.churchName,
    });
    if (!mail.ok) warning = `Saved, but no email was sent — ${mail.error}`;
  }

  return { ok: true, request: saved, ...(warning ? { warning } : {}) };
}

/**
 * Approve and launch the tenant in one click.
 *
 * The tenant is made by the same `createChurch` the console wizard uses, so a
 * church that arrives through a request gets exactly what a church made by hand
 * gets: roles, a cash box and a bank account, a WorkOS identity, a row in
 * `church_admins`, a place on the member roll, and the welcome mail. Anything
 * that fails is reported step by step instead of being hidden behind a generic
 * error, and the request is only marked provisioned once the church exists.
 */
export async function approvePortalRequest(
  id: string,
  input: {
    reviewerNotes?: string | null | undefined;
    reviewedBy?: string | undefined;
    sendWelcomeEmail?: boolean | undefined;
  } = {},
): Promise<PortalApprovalResult> {
  const current = await getPortalRequest(id);
  if (!current) return { ok: false, error: "That request no longer exists." };
  if (current.status === "provisioned" && current.provisionedChurchId) {
    return { ok: false, error: "That request has already been provisioned." };
  }
  if (current.status === "rejected") {
    return { ok: false, error: "That request was declined. Move it back to review first." };
  }

  const db = await getDb();
  // Mark the intent before the work, so an interrupted approval is traceable in
  // the audit trail instead of looking like nothing was ever decided.
  await db
    .update(churchPortalRequests)
    .set({
      status: "approved",
      reviewedAt: sqlTimestamp(new Date()),
      reviewedBy: input.reviewedBy ?? current.reviewedBy ?? null,
      ...(input.reviewerNotes !== undefined
        ? { reviewerNotes: input.reviewerNotes?.trim() || null }
        : {}),
      updatedAt: sqlTimestamp(new Date()),
    })
    .where(eq(churchPortalRequests.id, id));

  const result = await createChurch({
    name: current.churchName,
    slug: current.desiredSlug,
    legalName: current.churchName,
    country: "Philippines",
    enabledModules: modulesForApproval(current.priorityModules),
    admin: {
      fullName: current.requesterFullName,
      email: current.requesterEmail,
      title: current.requesterRole || "Church Administrator",
    },
    sendWelcomeEmail: input.sendWelcomeEmail !== false,
  });

  if (!result.ok) {
    await writeAudit({
      action: "update",
      entity: "portal-request",
      entityId: id,
      summary: `Portal request approved but provisioning failed: ${current.churchName} — ${result.error}`,
    }).catch(() => undefined);
    return { ok: false, error: result.error };
  }

  await db
    .update(churchPortalRequests)
    .set({
      status: "provisioned",
      provisionedChurchId: result.church.id,
      provisionedAt: sqlTimestamp(new Date()),
      updatedAt: sqlTimestamp(new Date()),
    })
    .where(eq(churchPortalRequests.id, id));

  const saved = (await getPortalRequest(id)) ?? current;
  const warning = result.warning ?? stepsWarning(result.steps ?? []);

  await writeAudit({
    action: "update",
    entity: "portal-request",
    entityId: id,
    churchId: result.church.id,
    summary: `Portal request provisioned: ${result.church.name} → ${result.church.slug}`,
  }).catch(() => undefined);

  return {
    ok: true,
    request: saved,
    church: result.church,
    ...(result.steps ? { steps: result.steps } : {}),
    ...(warning ? { warning } : {}),
  };
}
