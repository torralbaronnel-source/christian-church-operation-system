import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAdmins, churches, people, prayerInteractions, prayerRequests } from "@/lib/schema";
import { emailConfigured, sendTransactionalEmail } from "@/lib/email.server";
import { buildPrayerCrisisAlertEmail, prayerCrisisAlertSubject } from "@/lib/email-templates";
import { portalUrlForSlug } from "@/lib/portal-requests-directory";
import { readScope } from "@/lib/church-scope.server";
import { churchTagFor } from "@/features/organization/shared-scope";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  displayNameFor,
  prayerSheetText,
  publicWallRows,
  screenPrayerText,
  sortForTab,
  tabOfTier,
  tierOfTab,
  prayerCategories,
  prayerTiers,
  type PrayerRecord,
  type PrayerTab,
  type PrayerTier,
} from "./prayer-directory";

// Server-only work for Prayer Requests.
//
// The two doors are kept apart on purpose. A signed-in member's request carries
// their `person_id` and the person the session belongs to; a guest's request
// carries no identity at all, is rate-limited by address, and is screened before
// it can reach the public wall.
//
// These helpers do the database work and take the church id they act on. Who may
// read a wall is decided before they are called, by the shared session guard in
// the API layer, so no screen can widen access by asking differently.

type Row = typeof prayerRequests.$inferSelect;

export type PrayerResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Three submissions per address per hour, as the specification asks. */
const RATE_WINDOW_MINUTES = 60;
const RATE_MAX_PER_WINDOW = 3;

export type PrayerSubmission = {
  title: string;
  description: string;
  category?: string | undefined;
  confidentiality?: string | undefined;
  urgency?: string | undefined;
  isAnonymous?: boolean | undefined;
  requesterName?: string | undefined;
  requesterEmail?: string | undefined;
  requesterPhone?: string | undefined;
  /** The honeypot: a person never fills this in, a bot fills every box. */
  website?: string | undefined;
};

export type PrayerMeta = { ip?: string | undefined; userAgent?: string | undefined };

/** `2026-12-19 04:31:00`, the shape SQLite's `current_timestamp` writes. */
function sqlTimestamp(when: Date): string {
  return when.toISOString().slice(0, 19).replace("T", " ");
}

function newRequestId(): string {
  return `prq_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function interactionId(): string {
  return `pin_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/** A wall named by a string, defaulting to the public one rather than failing open. */
function toTier(value: string | undefined): PrayerTier {
  return (prayerTiers as readonly string[]).includes(value ?? "") ? (value as PrayerTier) : "public";
}

function toCategory(value: string | undefined): string {
  return prayerCategories.some((entry) => entry.id === value) ? (value as string) : "general";
}

function toUrgency(value: string | undefined): "normal" | "urgent" | "critical" {
  return value === "urgent" || value === "critical" ? value : "normal";
}

/**
 * A stable, one-way mark of a guest, so the same browser cannot inflate a count
 * by refreshing. Nothing here can be turned back into a person later.
 */
async function guestHash(meta: PrayerMeta): Promise<string> {
  const raw = `${meta.ip ?? ""}|${meta.userAgent ?? ""}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/** The pastor names for the follow-up line, without a join per row. */
async function pastorNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const db = await getDb();
  const rows = await db
    .select({ id: people.id, fullName: people.fullName })
    .from(people)
    .where(inArray(people.id, unique));
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

function toRecord(
  row: Row,
  pastors?: Map<string, string>,
  prayed?: Set<string>,
  churchName?: string | null,
): PrayerRecord {
  const pastorId = row.assignedPastorId ?? undefined;
  return {
    id: row.id,
    churchId: row.churchId,
    churchName: churchName ?? undefined,
    personId: row.personId ?? undefined,
    requesterName: row.requesterName,
    requesterEmail: row.requesterEmail ?? undefined,
    requesterPhone: row.requesterPhone ?? undefined,
    isAnonymous: Boolean(row.isAnonymous),
    submissionSource: row.submissionSource === "landing_page" ? "landing_page" : "portal",
    title: row.title,
    description: row.description,
    category: row.category,
    confidentiality: toTier(row.confidentiality),
    urgency: toUrgency(row.urgency),
    status: row.status === "answered" ? "answered" : row.status === "archived" ? "archived" : "active",
    isApproved: Boolean(row.isApproved),
    prayerCount: row.prayerCount,
    praiseReport: row.praiseReport ?? undefined,
    answeredAt: row.answeredAt ?? undefined,
    assignedPastorId: pastorId,
    assignedPastorName: pastorId ? pastors?.get(pastorId) : undefined,
    pastoralNotes: row.pastoralNotes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    prayedByMe: row.id ? (prayed?.has(row.id) ?? false) : false,
  };
}

/** The church a public request belongs to, by the address it was sent from. */
async function churchBySlug(slug: string): Promise<{ id: string; name: string; slug: string } | null> {
  const db = await getDb();
  const [row] = await db
    .select({ id: churches.id, name: churches.name, slug: churches.slug })
    .from(churches)
    .where(eq(churches.slug, slug))
    .limit(1);
  return row ?? null;
}

/** One request of one church, or null. The church id is part of the key. */
async function findRequest(churchId: string, id: string): Promise<Row | null> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(prayerRequests)
    .where(and(eq(prayerRequests.churchId, churchId), eq(prayerRequests.id, id)))
    .limit(1);
  return row ?? null;
}

/**
 * One request the open church may actually reach, or null.
 *
 * Its own requests always answer. A sister church's answer only through the
 * public wall, and only when the organization's prayer agreement includes this
 * church — the same rule the list read uses, so a screen can never act on a row
 * it was not allowed to see.
 *
 * The warriors wall and the pastors' vault are never reached from here: the
 * cross-church branch filters on the public wall, so an agreement about the wall
 * cannot open the two cabinets told to one church in confidence.
 */
async function findRequestForReader(churchId: string, id: string): Promise<Row | null> {
  const own = await findRequest(churchId, id);
  if (own) return own;
  const requestId = id?.trim() ?? "";
  if (!requestId) return null;

  const scope = await readScope(churchId, "prayer");
  const sisters = scope.churchIds.filter((entry) => entry !== churchId);
  if (!scope.shared || sisters.length === 0) return null;

  const db = await getDb();
  const [row] = await db
    .select()
    .from(prayerRequests)
    .where(
      and(
        eq(prayerRequests.id, requestId),
        inArray(prayerRequests.churchId, sisters),
        eq(prayerRequests.confidentiality, "public"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * One wall of one church.
 *
 * A quarantined public request is only returned when the reader may moderate, so
 * a member with plain read access never sees what a moderator has not cleared.
 * The pastors wall is fetched only after its own guard has said yes.
 */
export async function listPrayerTab(
  churchId: string,
  tab: PrayerTab,
  options: { viewerPersonId?: string | null | undefined; canModerate?: boolean | undefined } = {},
): Promise<PrayerResult<PrayerRecord[]>> {
  try {
    const tier = tierOfTab(tab);
    const db = await getDb();
    // The public wall is the one wall an organization may read together. The
    // warriors wall and the pastors' vault stay with the church they were told
    // to, whatever the organization agreed about the wall.
    const scope = tier === "public" ? await readScope(churchId, "prayer") : null;
    const churchIds = scope && scope.churchIds.length > 0 ? scope.churchIds : [churchId];
    const rows = await db
      .select()
      .from(prayerRequests)
      .where(and(inArray(prayerRequests.churchId, churchIds), eq(prayerRequests.confidentiality, tier)))
      .orderBy(desc(prayerRequests.createdAt))
      .limit(300);

    const visible = tier === "public" && !options.canModerate ? rows.filter((row) => Boolean(row.isApproved)) : rows;
    const prayed = await prayersByViewer(
      options.viewerPersonId ?? null,
      visible.map((row) => row.id),
    );
    const pastors = await pastorNames(visible.map((row) => row.assignedPastorId ?? "").filter(Boolean));
    return {
      ok: true,
      data: sortForTab(
        visible.map((row) =>
          toRecord(row, pastors, prayed, scope ? churchTagFor(scope, row.churchId) : null),
        ),
      ),
    };
  } catch {
    return { ok: false, error: "Could not load the prayer requests." };
  }
}

/**
 * Which of these requests this member has already prayed for.
 *
 * The open church is not part of the filter: one request id belongs to exactly
 * one church, and a shared wall puts a sister church's requests in front of the
 * same person — filtering by the open church would hide their own "you prayed".
 */
async function prayersByViewer(personId: string | null, requestIds: string[]): Promise<Set<string>> {
  if (!personId || requestIds.length === 0) return new Set();
  const db = await getDb();
  const rows = await db
    .select({ prayerRequestId: prayerInteractions.prayerRequestId })
    .from(prayerInteractions)
    .where(
      and(
        eq(prayerInteractions.personId, personId),
        inArray(prayerInteractions.prayerRequestId, requestIds),
      ),
    );
  return new Set(rows.map((row) => row.prayerRequestId));
}

/**
 * A signed-in member's request.
 *
 * Their name is taken from the record the session belongs to, not from the
 * browser, unless they ask to be anonymous on the wall — and even then the
 * pastors still see who asked.
 */
export async function createPrayerRequest(
  churchId: string,
  input: PrayerSubmission & { requesterName: string },
  options: { personId?: string | null | undefined } = {},
): Promise<PrayerResult<PrayerRecord>> {
  try {
    const title = input.title.trim();
    const description = input.description.trim();
    if (title.length < 4) return { ok: false, error: "Give the request a short title." };
    if (description.length < 10) return { ok: false, error: "Write at least a sentence about what to pray for." };

    const tier = toTier(input.confidentiality);
    const verdict = tier === "public" ? screenPrayerText(`${title} ${description}`) : { approved: true };

    const db = await getDb();
    const id = newRequestId();
    await db.insert(prayerRequests).values({
      id,
      churchId,
      personId: options.personId ?? null,
      requesterName: input.requesterName.trim(),
      requesterEmail: input.requesterEmail?.trim().toLowerCase() || null,
      requesterPhone: input.requesterPhone?.trim() || null,
      isAnonymous: Boolean(input.isAnonymous),
      submissionSource: "portal",
      title,
      description,
      category: toCategory(input.category),
      confidentiality: tier,
      urgency: toUrgency(input.urgency),
      status: "active",
      isApproved: verdict.approved,
      prayerCount: 0,
      createdAt: sqlTimestamp(new Date()),
      updatedAt: sqlTimestamp(new Date()),
    });

    const row = await findRequest(churchId, id);
    if (!row) return { ok: false, error: "The request was saved but could not be read back." };

    await writeAudit({
      action: "create",
      entity: "prayer-request",
      entityId: id,
      churchId,
      summary: `Prayer request recorded (${tier}): ${title}`,
    }).catch(() => undefined);

    if (tier === "pastoral" && toUrgency(input.urgency) === "critical") {
      await alertPastors(churchId, row).catch(() => undefined);
    }

    return { ok: true, data: toRecord(row) };
  } catch {
    return { ok: false, error: "Could not save the prayer request." };
  }
}

/**
 * A request from the church's own website, from somebody with no account.
 *
 * The checks run in the order a caller can act on: the honeypot first (a bot is
 * not owed an explanation), then the hourly limit, then the word screen. A
 * screened request is still saved — a person reads it — but it waits off the
 * wall until they do.
 */
export async function submitPublicPrayer(
  slug: string,
  input: PrayerSubmission,
  meta: PrayerMeta = {},
): Promise<PrayerResult<{ id: string; quarantined: boolean; note?: string }>> {
  if ((input.website ?? "").trim()) {
    return { ok: false, error: "That submission looked automated, so it was not sent." };
  }

  const church = await churchBySlug(slug);
  if (!church) return { ok: false, error: "That church address was not found." };

  const title = input.title.trim();
  const description = input.description.trim();
  const name = (input.requesterName ?? "").trim();
  if (name.length < 2) return { ok: false, error: "Tell us your name, or tick that you would like to stay anonymous." };
  if (title.length < 4) return { ok: false, error: "Give the request a short title." };
  if (description.length < 10) return { ok: false, error: "Write at least a sentence about what to pray for." };

  const db = await getDb();
  const ip = (meta.ip ?? "").trim();
  if (ip) {
    const cutoff = sqlTimestamp(new Date(Date.now() - RATE_WINDOW_MINUTES * 60_000));
    const recent = await db
      .select({ id: prayerRequests.id })
      .from(prayerRequests)
      .where(and(eq(prayerRequests.churchId, church.id), eq(prayerRequests.ipAddress, ip), gte(prayerRequests.createdAt, cutoff)));
    if (recent.length >= RATE_MAX_PER_WINDOW) {
      return { ok: false, error: "A few prayers were already sent from this connection. Please try again in an hour." };
    }
  }

  const tier = toTier(input.confidentiality);
  const verdict = tier === "public" ? screenPrayerText(`${title} ${description}`) : { approved: true };

  const id = newRequestId();
  try {
    await db.insert(prayerRequests).values({
      id,
      churchId: church.id,
      personId: null,
      requesterName: name,
      requesterEmail: input.requesterEmail?.trim().toLowerCase() || null,
      requesterPhone: input.requesterPhone?.trim() || null,
      isAnonymous: Boolean(input.isAnonymous),
      submissionSource: "landing_page",
      title,
      description,
      category: toCategory(input.category),
      confidentiality: tier,
      urgency: toUrgency(input.urgency),
      status: "active",
      isApproved: verdict.approved,
      prayerCount: 0,
      ipAddress: ip || null,
      createdAt: sqlTimestamp(new Date()),
      updatedAt: sqlTimestamp(new Date()),
    });
  } catch {
    return { ok: false, error: "Could not send the prayer request. Please try again." };
  }

  await writeAudit({
    action: "create",
    entity: "prayer-request",
    entityId: id,
    churchId: church.id,
    summary: `Prayer request from the church website (${tier})${verdict.approved ? "" : " — held for review"}`,
  }).catch(() => undefined);

  if (tier === "pastoral" && toUrgency(input.urgency) === "critical") {
    const row = await findRequest(church.id, id);
    if (row) await alertPastors(church.id, row, church.slug).catch(() => undefined);
  }

  const quarantined = !verdict.approved;
  return {
    ok: true,
    data: { id, quarantined, ...(quarantined ? { note: verdict.reason ?? "" } : {}) },
  };
}

/**
 * Tell the pastors about a crisis need.
 *
 * The recipients are the church's own active admins, so the alert lands with the
 * people who carry the church rather than at a platform inbox. A missing mail
 * setup never loses the request: it is already saved on the pastors' wall.
 */
async function alertPastors(churchId: string, row: Row, slug?: string): Promise<void> {
  if (!emailConfigured()) return;
  const db = await getDb();
  const [church] = await db
    .select({ name: churches.name, slug: churches.slug })
    .from(churches)
    .where(eq(churches.id, churchId))
    .limit(1);
  if (!church) return;
  const admins = await db
    .select({ email: churchAdmins.email })
    .from(churchAdmins)
    .where(and(eq(churchAdmins.churchId, churchId), eq(churchAdmins.status, "active")))
    .limit(5);
  const recipients = [...new Set(admins.map((admin) => admin.email).filter(Boolean))];
  if (recipients.length === 0) return;

  const portalUrl = portalUrlForSlug(slug ?? church.slug);
  await Promise.all(
    recipients.map((to) =>
      sendTransactionalEmail({
        to,
        subject: prayerCrisisAlertSubject(church.name),
        html: buildPrayerCrisisAlertEmail({
          churchName: church.name,
          title: row.title,
          description: row.description,
          requesterName: row.requesterName,
          requesterPhone: row.requesterPhone ?? "not given",
          portalUrl,
        }),
        churchName: church.name,
      }).catch(() => undefined),
    ),
  );
}

/**
 * "I prayed for this".
 *
 * A member counts once, and a guest counts once per browser, because both are
 * guarded by a unique index: tapping twice is a no-op rather than a bigger
 * number. The count is only raised when a row is really inserted.
 */
export async function prayForRequest(
  churchId: string,
  requestId: string,
  options: { personId?: string | null | undefined; meta?: PrayerMeta | undefined } = {},
): Promise<PrayerResult<{ prayerCount: number; alreadyPrayed: boolean }>> {
  try {
    const row = await findRequestForReader(churchId, requestId);
    if (!row) return { ok: false, error: "That prayer request was not found." };
    if (!row.isApproved) return { ok: false, error: "That request is still waiting for review." };

    const db = await getDb();
    const personId = options.personId ?? null;
    const hash = personId ? null : await guestHash(options.meta ?? {});

    const existing = await db
      .select({ id: prayerInteractions.id })
      .from(prayerInteractions)
      .where(
        and(
          eq(prayerInteractions.prayerRequestId, requestId),
          personId
            ? eq(prayerInteractions.personId, personId)
            : eq(prayerInteractions.visitorHash, hash ?? ""),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      return { ok: true, data: { prayerCount: row.prayerCount, alreadyPrayed: true } };
    }

    try {
      await db.insert(prayerInteractions).values({
        id: interactionId(),
        churchId: row.churchId,
        prayerRequestId: requestId,
        personId,
        visitorHash: hash,
      });
    } catch {
      // The unique index caught a second tap that raced the first one.
      return { ok: true, data: { prayerCount: row.prayerCount, alreadyPrayed: true } };
    }

    await db
      .update(prayerRequests)
      .set({ prayerCount: sql`${prayerRequests.prayerCount} + 1`, updatedAt: sqlTimestamp(new Date()) })
      .where(and(eq(prayerRequests.churchId, row.churchId), eq(prayerRequests.id, requestId)));

    return { ok: true, data: { prayerCount: row.prayerCount + 1, alreadyPrayed: false } };
  } catch {
    return { ok: false, error: "Could not record that you prayed. Please try again." };
  }
}

/** The public wall of a church website: approved public requests, names masked. */
export async function publicPrayerWall(slug: string): Promise<PrayerResult<PrayerRecord[]>> {
  try {
    const church = await churchBySlug(slug);
    if (!church) return { ok: false, error: "That church address was not found." };
    const db = await getDb();
    const rows = await db
      .select()
      .from(prayerRequests)
      .where(and(eq(prayerRequests.churchId, church.id), eq(prayerRequests.confidentiality, "public")))
      .orderBy(desc(prayerRequests.createdAt))
      .limit(60);
    const records = sortForTab(rows.map((row) => toRecord(row)));
    return { ok: true, data: publicWallRows(records).slice(0, 24) };
  } catch {
    return { ok: false, error: "Could not load the prayer wall." };
  }
}

/** A praise report turns an active request into an answered one. */
export async function recordPraiseReport(
  churchId: string,
  requestId: string,
  praiseReport: string,
  options: { actor?: string | undefined } = {},
): Promise<PrayerResult<PrayerRecord>> {
  try {
    const text = praiseReport.trim();
    if (text.length < 3) return { ok: false, error: "Write a line about how God answered." };
    const row = await findRequestForReader(churchId, requestId);
    if (!row) return { ok: false, error: "That prayer request was not found." };
    if (row.status === "answered") return { ok: false, error: "That request is already marked as answered." };

    const db = await getDb();
    await db
      .update(prayerRequests)
      .set({
        status: "answered",
        praiseReport: text,
        answeredAt: sqlTimestamp(new Date()),
        updatedAt: sqlTimestamp(new Date()),
      })
      .where(and(eq(prayerRequests.churchId, row.churchId), eq(prayerRequests.id, requestId)));

    await writeAudit({
      action: "update",
      entity: "prayer-request",
      entityId: requestId,
      churchId: row.churchId,
      summary: `Prayer marked as answered: ${row.title}`,
      ...(options.actor ? { actor: options.actor } : {}),
    }).catch(() => undefined);

    return { ok: true, data: toRecord({ ...row, status: "answered", praiseReport: text, answeredAt: sqlTimestamp(new Date()) }) };
  } catch {
    return { ok: false, error: "Could not save the praise report." };
  }
}

/** Let a screened request onto the wall, or take it off again. */
export async function setPrayerApproval(
  churchId: string,
  requestId: string,
  approved: boolean,
): Promise<PrayerResult<PrayerRecord>> {
  try {
    const row = await findRequestForReader(churchId, requestId);
    if (!row) return { ok: false, error: "That prayer request was not found." };
    const db = await getDb();
    await db
      .update(prayerRequests)
      .set({ isApproved: approved, updatedAt: sqlTimestamp(new Date()) })
      .where(and(eq(prayerRequests.churchId, row.churchId), eq(prayerRequests.id, requestId)));

    await writeAudit({
      action: "update",
      entity: "prayer-request",
      entityId: requestId,
      churchId: row.churchId,
      summary: approved ? `Prayer request allowed onto the wall: ${row.title}` : `Prayer request hidden from the wall: ${row.title}`,
    }).catch(() => undefined);

    return { ok: true, data: toRecord({ ...row, isApproved: approved }) };
  } catch {
    return { ok: false, error: "Could not change that request." };
  }
}

/** The pastors' own note on a request, and who is carrying it. */
export async function savePrayerPastoralNote(
  churchId: string,
  requestId: string,
  input: { notes: string; assignedPastorId?: string | null | undefined },
): Promise<PrayerResult<PrayerRecord>> {
  try {
    const notes = input.notes.trim();
    if (notes.length < 3) return { ok: false, error: "Write at least a short note." };
    const row = await findRequest(churchId, requestId);
    if (!row) return { ok: false, error: "That prayer request was not found." };

    const db = await getDb();
    await db
      .update(prayerRequests)
      .set({
        pastoralNotes: notes,
        ...(input.assignedPastorId !== undefined ? { assignedPastorId: input.assignedPastorId || null } : {}),
        updatedAt: sqlTimestamp(new Date()),
      })
      .where(and(eq(prayerRequests.churchId, churchId), eq(prayerRequests.id, requestId)));

    await writeAudit({
      action: "update",
      entity: "prayer-request",
      entityId: requestId,
      churchId,
      summary: `Pastoral note recorded on: ${row.title}`,
    }).catch(() => undefined);

    const pastors = await pastorNames([input.assignedPastorId ?? row.assignedPastorId ?? ""]);
    return {
      ok: true,
      data: toRecord(
        {
          ...row,
          pastoralNotes: notes,
          assignedPastorId: input.assignedPastorId !== undefined ? input.assignedPastorId || null : row.assignedPastorId,
        },
        pastors,
      ),
    };
  } catch {
    return { ok: false, error: "Could not save the note." };
  }
}

/**
 * The weekly prayer sheet for the intercessory meeting.
 *
 * It leaves out the pastors' vault and every contact detail, because this sheet
 * is printed and carried into a room: it holds what to pray for and who asked,
 * nothing more.
 */
export async function churchPrayerSheet(churchId: string): Promise<PrayerResult<{ churchName: string; text: string }>> {
  try {
    const db = await getDb();
    const [church] = await db
      .select({ name: churches.name })
      .from(churches)
      .where(eq(churches.id, churchId))
      .limit(1);
    if (!church) return { ok: false, error: "That church was not found." };

    const rows = await db
      .select()
      .from(prayerRequests)
      .where(eq(prayerRequests.churchId, churchId))
      .orderBy(desc(prayerRequests.createdAt))
      .limit(300);

    const meetingOn = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
    const text = prayerSheetText(rows.map((row) => toRecord(row)), church.name, meetingOn);
    return { ok: true, data: { churchName: church.name, text } };
  } catch {
    return { ok: false, error: "Could not build the prayer sheet." };
  }
}

/** Re-exported so a screen can name a tab without reaching into the rules file. */
export { tabOfTier };
export type { PrayerRecord, PrayerTab, PrayerTier };
export { displayNameFor };

/**
 * The wall one request lives on.
 *
 * An edit is guarded by the wall the request is actually on, so the tier is read
 * here rather than taken from the browser: a screen that claimed "public" could
 * not otherwise reach the pastors' vault.
 */
export async function prayerTierOf(churchId: string, requestId: string): Promise<PrayerTier | null> {
  const row = await findRequestForReader(churchId, requestId);
  return row ? toTier(row.confidentiality) : null;
}

/** The church behind a website address, for the guest "I prayed" call. */
export async function churchIdForSlug(slug: string): Promise<string | null> {
  const church = await churchBySlug(slug);
  return church?.id ?? null;
}
