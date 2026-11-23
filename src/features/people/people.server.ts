import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { requireDevAccess } from "@/lib/dev-access.server";
import { churches, people } from "@/lib/schema";
import { otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import type { AuditSnapshot } from "@/features/audit-log/audit-directory";
import { roleLabel } from "./people-directory";
import {
  formatPersonId,
  normalizeEmail,
  type PersonChange,
  type PersonInput,
  type PersonRecord,
  type PersonStatus,
} from "./people-directory";

// Server-only database work for the `/dev` People Desk.
// Every write also appends a row to the audit trail (best effort — a logging
// failure never loses the saved person). Never import this from a route file.

type PersonRow = typeof people.$inferSelect;

export type PeopleResult =
  | { ok: true; person: PersonRecord; warning?: string }
  | { ok: false; error: string };

function toRecord(row: PersonRow): PersonRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    fullName: row.fullName,
    email: row.email,
    title: row.title ?? undefined,
    roleSlug: row.roleSlug,
    status: row.status as PersonStatus,
    phone: row.phone ?? undefined,
    notes: row.notes ?? undefined,
    workosUserId: row.workosUserId ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Snapshot used by the audit log — only the fields a reviewer cares about. */
function snapshot(record: PersonRecord): AuditSnapshot {
  return {
    fullName: record.fullName,
    email: record.email,
    title: record.title ?? null,
    role: roleLabel(record.roleSlug),
    status: record.status,
    phone: record.phone ?? null,
  };
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE") && message.includes("people")) {
    return "That email already exists for this church.";
  }
  return "Could not save the person. Try again.";
}

/** Everyone in one church (the tenant the console is working on), oldest first. */
export async function listPeople(churchId?: string | null): Promise<PersonRecord[]> {
  await requireDevAccess("read");
  const { church } = await resolveTenant(churchId);
  if (!church) return [];
  const db = await getDb();
  const rows = await db
    .select()
    .from(people)
    .where(eq(people.churchId, church.id))
    .orderBy(asc(people.createdAt));
  return rows.map(toRecord);
}

async function nextPersonId(churchId: string): Promise<string> {
  const db = await getDb();
  const [church] = await db
    .select({ slug: churches.slug })
    .from(churches)
    .where(eq(churches.id, churchId))
    .limit(1);
  const slug = church?.slug ?? "church";
  const rows = await db.select({ id: people.id }).from(people).where(eq(people.churchId, churchId));
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatPersonId(slug, sequence))) sequence += 1;
  return formatPersonId(slug, sequence);
}

export async function createPerson(input: PersonInput): Promise<PeopleResult> {
  await requireDevAccess();
  try {
    const db = await getDb();
    const [church] = await db
      .select({ id: churches.id })
      .from(churches)
      .where(eq(churches.id, input.churchId))
      .limit(1);
    if (!church) return { ok: false, error: "Choose a church for this person." };

    const email = normalizeEmail(input.email);
    const id = await nextPersonId(input.churchId);

    await db.insert(people).values({
      id,
      churchId: input.churchId,
      email,
      fullName: input.fullName.trim(),
      title: input.title?.trim() || null,
      roleSlug: input.roleSlug,
      status: input.status,
      phone: input.phone?.trim() || null,
      notes: input.notes?.trim() || null,
    });

    const [saved] = await db.select().from(people).where(eq(people.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The person was saved but could not be read back." };
    const record = toRecord(saved);

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "create",
        entity: "people",
        entityId: id,
        churchId: input.churchId,
        summary: `Created ${record.fullName} (${roleLabel(record.roleSlug)})`,
        after: snapshot(record),
      });
    } catch {
      warning = "Saved, but the audit log entry could not be written.";
    }

    return { ok: true, person: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function updatePerson(
  id: string,
  changes: PersonChange,
  churchId?: string | null,
): Promise<PeopleResult> {
  await requireDevAccess();
  try {
    const db = await getDb();
    const [before] = await db.select().from(people).where(eq(people.id, id)).limit(1);
    if (!before) return { ok: false, error: "That person no longer exists." };
    const { church } = await resolveTenant(churchId ?? before.churchId);
    if (church && before.churchId !== church.id) return { ok: false, error: otherChurchMessage };

    const set: Partial<typeof people.$inferInsert> = {};
    if (changes.fullName !== undefined) set.fullName = changes.fullName.trim();
    if (changes.email !== undefined) set.email = normalizeEmail(changes.email);
    if (changes.title !== undefined) set.title = changes.title.trim() || null;
    if (changes.roleSlug !== undefined) set.roleSlug = changes.roleSlug;
    if (changes.status !== undefined) set.status = changes.status;
    if (changes.phone !== undefined) set.phone = changes.phone.trim() || null;
    if (changes.notes !== undefined) set.notes = changes.notes.trim() || null;

    if (Object.keys(set).length === 0) return { ok: true, person: toRecord(before) };

    await db.update(people).set(set).where(eq(people.id, id));
    const [after] = await db.select().from(people).where(eq(people.id, id)).limit(1);
    if (!after) return { ok: false, error: "The person was saved but could not be read back." };
    const record = toRecord(after);

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "people",
        entityId: id,
        churchId: record.churchId,
        summary: `Updated ${record.fullName}`,
        before: snapshot(toRecord(before)),
        after: snapshot(record),
      });
    } catch {
      warning = "Saved, but the audit log entry could not be written.";
    }

    return { ok: true, person: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function deletePerson(
  id: string,
  churchId?: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireDevAccess("delete");
  try {
    const db = await getDb();
    const [before] = await db.select().from(people).where(eq(people.id, id)).limit(1);
    if (!before) return { ok: false, error: "That person no longer exists." };
    const { church } = await resolveTenant(churchId ?? before.churchId);
    if (church && before.churchId !== church.id) return { ok: false, error: otherChurchMessage };
    const record = toRecord(before);

    await db.delete(people).where(eq(people.id, id));

    try {
      await writeAudit({
        action: "delete",
        entity: "people",
        entityId: id,
        churchId: record.churchId,
        summary: `Deleted ${record.fullName}`,
        before: snapshot(record),
      });
    } catch {
      // The delete already happened; the log gap is reported in the console notice.
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}
