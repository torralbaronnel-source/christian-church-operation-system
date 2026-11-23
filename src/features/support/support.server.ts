import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getCookie } from "@tanstack/react-start/server";
import { getDb } from "@/lib/db.server";
import { platformUsers, supportTicketMessages, supportTickets } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { requestIdentity } from "@/lib/auth-session.server";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { formatTicketNumber, type TicketDraft, type TicketExtra, type TicketMessage, type TicketRecord } from "./support-directory";

// Server-only database work for the IT & support ticket desk.
//
// Two callers, two guarantees:
//   - a church user reads and writes only its OWN church's tickets, because
//     every query below filters by the church id resolved from the session;
//   - platform staff read across tenants, because the console guard proves a
//     platform session first.
// Internal notes are filtered here, server-side, never by hiding a button.
// Never import this from a route/component file.

export type SupportResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

type TicketRow = typeof supportTickets.$inferSelect;
type MessageRow = typeof supportTicketMessages.$inferSelect;

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (/required|must be|too short|too long|gives|describe/.test(message)) return { ok: false, error: message };
  return { ok: false, error: fallback };
}

async function churchOf(churchId?: string | null) {
  const { church, notFound } = await resolveTenant(churchId);
  if (notFound) throw new Error(otherChurchMessage);
  if (!church) throw new Error(missingChurchMessage);
  return church;
}

function messageOf(row: MessageRow): TicketMessage {
  return {
    id: row.id,
    ticketId: row.ticketId,
    senderType: row.senderType === "platform_staff" ? "platform_staff" : "church_user",
    senderName: row.senderName,
    message: row.message,
    internal: row.isInternal,
    createdAt: row.createdAt,
  };
}

function toRecord(
  row: TicketRow,
  messages: MessageRow[],
  extra?: TicketExtra,
): TicketRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    churchName: extra?.churchName,
    ticketNumber: row.ticketNumber,
    title: row.title,
    description: row.description,
    type: row.type as TicketRecord["type"],
    module: row.module as TicketRecord["module"],
    priority: row.priority as TicketRecord["priority"],
    status: row.status as TicketRecord["status"],
    createdByName: row.createdByName,
    createdByEmail: row.createdByEmail,
    createdByPersonId: row.createdByPersonId ?? undefined,
    assignedStaffId: row.assignedStaffId ?? undefined,
    assignedStaffName: extra?.assignedStaffName,
    systemContext: row.systemContext ?? undefined,
    resolvedAt: row.resolvedAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    messages: messages.map(messageOf),
  };
}

/** The next platform-wide ticket number. */
async function nextTicketNumber(): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${supportTickets.ticketNumber}), 1000)` })
    .from(supportTickets);
  return (row?.max ?? 1000) + 1;
}

// ---------------------------------------------------------------------------
// Church portal side
// ---------------------------------------------------------------------------

/**
 * This church's tickets, newest first.
 *
 * Internal staff notes are removed BEFORE the rows leave this function, so the
 * portal cannot show them even if a component asked for the whole thread.
 */
export async function listChurchTickets(churchId?: string | null): Promise<TicketRecord[]> {
  const church = await churchOf(churchId);
  const db = await getDb();
  const rows = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.churchId, church.id))
    .orderBy(desc(supportTickets.createdAt));
  if (!rows.length) return [];
  const threads = await db
    .select()
    .from(supportTicketMessages)
    .where(and(eq(supportTicketMessages.churchId, church.id), eq(supportTicketMessages.isInternal, false)))
    .orderBy(asc(supportTicketMessages.createdAt));
  const byTicket = new Map<string, MessageRow[]>();
  for (const message of threads) {
    const list = byTicket.get(message.ticketId) ?? [];
    list.push(message);
    byTicket.set(message.ticketId, list);
  }
  return rows.map((row) => toRecord(row, byTicket.get(row.id) ?? []));
}

/**
 * Who is filing the ticket.
 *
 * A church person is linked to the ticket by their `people` row. A platform
 * operator holds no tenant row by design, so their ticket keeps the name and
 * email snapshot and stores no person id — writing their platform id into
 * `created_by_person_id` would break the foreign key to `people`.
 */
async function reporterOf() {
  const identity = await requestIdentity();
  const session = identity.session;
  if (session) {
    if (session.isPlatform) {
      return { personId: null, fullName: session.person.fullName, email: session.person.email };
    }
    return { personId: session.person.id, fullName: session.person.fullName, email: session.person.email };
  }
  // A console sign-in is a person too. Without this, a staff member working
  // inside a church portal would be told to sign in while already signed in.
  const staff = identity.platformStaff;
  if (staff) return { personId: null, fullName: staff.fullName, email: staff.email };
  throw new Error("Sign in required.");
}

/** Raise a new ticket for this church, with the reporter snapshotted. */
export async function createChurchTicket(
  draft: TicketDraft,
  churchId?: string | null,
): Promise<SupportResult<TicketRecord>> {
  try {
    const church = await churchOf(churchId);
    const reporter = await reporterOf();
    const db = await getDb();
    const id = crypto.randomUUID();
    const ticketNumber = await nextTicketNumber();
    await db.insert(supportTickets).values({
      id,
      churchId: church.id,
      ticketNumber,
      createdByPersonId: reporter.personId,
      createdByName: reporter.fullName,
      createdByEmail: reporter.email,
      title: draft.title,
      description: draft.description,
      type: draft.type,
      module: draft.module,
      priority: draft.priority,
      status: "open",
      systemContext: draft.systemContext ?? null,
    });
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!row) throw new Error("The ticket could not be created.");
    return { ok: true, data: toRecord(row, []) };
  } catch (error) {
    return fail(error, "Could not save the ticket in the database.");
  }
}

/** A church user adds a public follow-up to its own ticket. */
export async function replyToOwnTicket(
  ticketId: string,
  message: string,
  churchId?: string | null,
): Promise<SupportResult<TicketRecord>> {
  try {
    const church = await churchOf(churchId);
    const sender = await reporterOf();
    const db = await getDb();
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.churchId, church.id)))
      .limit(1);
    if (!ticket) throw new Error("That ticket is not on this church's list.");
    await db.insert(supportTicketMessages).values({
      id: crypto.randomUUID(),
      ticketId: ticket.id,
      churchId: church.id,
      senderType: "church_user",
      senderId: sender.personId ?? "platform-staff",
      senderName: sender.fullName,
      message,
      isInternal: false,
    });
    await db
      .update(supportTickets)
      .set({ updatedAt: sql`(current_timestamp)` })
      .where(eq(supportTickets.id, ticket.id));
    const threads = await db
      .select()
      .from(supportTicketMessages)
      .where(and(eq(supportTicketMessages.ticketId, ticket.id), eq(supportTicketMessages.isInternal, false)))
      .orderBy(asc(supportTicketMessages.createdAt));
    return { ok: true, data: toRecord(ticket, threads) };
  } catch (error) {
    return fail(error, "Could not add your reply to the ticket.");
  }
}

// ---------------------------------------------------------------------------
// Developer console side
// ---------------------------------------------------------------------------

/** The console guard: a verified platform staff session, or nothing. */
export async function requireStaff() {
  const staff = await getDevStaff(getCookie(devCookieName));
  if (!staff) throw new Error("Platform staff sign-in required.");
  return staff;
}

/** Every ticket on the platform, for the console queue. */
export async function listAllTickets(): Promise<TicketRecord[]> {
  await requireStaff();
  const db = await getDb();
  const rows = await db
    .select()
    .from(supportTickets)
    .orderBy(desc(supportTickets.createdAt));
  if (!rows.length) return [];
  const [threads, staff] = await Promise.all([
    db.select().from(supportTicketMessages).orderBy(asc(supportTicketMessages.createdAt)),
    db.select({ id: platformUsers.id, fullName: platformUsers.fullName }).from(platformUsers),
  ]);
  const staffNames = new Map(staff.map((row) => [row.id, row.fullName]));
  const byTicket = new Map<string, MessageRow[]>();
  for (const message of threads) {
    const list = byTicket.get(message.ticketId) ?? [];
    list.push(message);
    byTicket.set(message.ticketId, list);
  }
  return rows.map((row) =>
    toRecord(row, byTicket.get(row.id) ?? [], {
      ...(row.assignedStaffId ? { assignedStaffName: staffNames.get(row.assignedStaffId) } : {}),
    }),
  );
}

/** Change status, priority or assignee from the console. */
export async function updateTicket(
  id: string,
  changes: { status?: TicketRecord["status"]; priority?: TicketRecord["priority"]; assignedStaffId?: string | null },
): Promise<SupportResult<TicketRecord>> {
  try {
    const staff = await requireStaff();
    const db = await getDb();
    const [before] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!before) throw new Error("That ticket does not exist.");
    const patch: Partial<TicketRow> = {};
    if (changes.status) {
      patch.status = changes.status;
      patch.resolvedAt = changes.status === "resolved" ? (sql.raw("current_timestamp") as unknown as string) : null;
    }
    if (changes.priority) patch.priority = changes.priority;
    if (changes.assignedStaffId !== undefined) {
      patch.assignedStaffId = changes.assignedStaffId ?? null;
    }
    if (changes.assignedStaffId === undefined && changes.status && changes.status !== "resolved") {
      // A staff member who moves a ticket forward takes it, unless it is already
      // assigned to someone else — two people should not silently share a desk.
      if (!before.assignedStaffId) patch.assignedStaffId = staff.id;
    }
    await db.update(supportTickets).set(patch).where(eq(supportTickets.id, id));
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!row) throw new Error("That ticket does not exist.");
    const threads = await db
      .select()
      .from(supportTicketMessages)
      .where(eq(supportTicketMessages.ticketId, row.id))
      .orderBy(asc(supportTicketMessages.createdAt));
    const [assignee] = row.assignedStaffId
      ? await db.select({ fullName: platformUsers.fullName }).from(platformUsers).where(eq(platformUsers.id, row.assignedStaffId)).limit(1)
      : [];
    return { ok: true, data: toRecord(row, threads, { ...(assignee?.fullName ? { assignedStaffName: assignee.fullName } : {}) }) };
  } catch (error) {
    return fail(error, "Could not update the ticket.");
  }
}

/**
 * A staff reply: `internal: true` is a private note that never reaches the
 * church portal, `false` is a public answer the church can read.
 */
export async function replyAsStaff(
  id: string,
  message: string,
  internal: boolean,
): Promise<SupportResult<TicketRecord>> {
  try {
    const staff = await requireStaff();
    const db = await getDb();
    const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!ticket) throw new Error("That ticket does not exist.");
    await db.insert(supportTicketMessages).values({
      id: crypto.randomUUID(),
      ticketId: ticket.id,
      churchId: ticket.churchId,
      senderType: "platform_staff",
      senderId: staff.id,
      senderName: staff.fullName,
      message,
      isInternal: internal,
    });
    const patch: Partial<TicketRow> = {};
    // A public answer moves an untouched ticket to "in review" — the church can
    // see that somebody has picked it up.
    if (!internal && ticket.status === "open") patch.status = "in_review";
    if (!ticket.assignedStaffId) patch.assignedStaffId = staff.id;
    await db.update(supportTickets).set(patch).where(eq(supportTickets.id, ticket.id));
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticket.id)).limit(1);
    if (!row) throw new Error("That ticket does not exist.");
    const threads = await db
      .select()
      .from(supportTicketMessages)
      .where(eq(supportTicketMessages.ticketId, row.id))
      .orderBy(asc(supportTicketMessages.createdAt));
    return { ok: true, data: toRecord(row, threads, { assignedStaffName: staff.fullName }) };
  } catch (error) {
    return fail(error, "Could not send the reply.");
  }
}
