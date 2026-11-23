import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchMembers, households } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  firstHouseholdDraftError,
  formatHouseholdId,
  fullNameOf,
  normalizeHouseholdRole,
  normalizeFamilyName,
  sortHouseholdMembers,
  validateHouseholdDraft,
  type HouseholdChange,
  type HouseholdDraft,
  type HouseholdMember,
  type HouseholdRecord,
} from "./households-directory";

// Server-only database work for Household / Family Units.
// Every read and write below filters by ONE church id, resolved by the shared
// tenant rule, so a family can never be assembled out of two tenants' members.
// Never import this from a route/component file.

export type HouseholdsResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

type HouseholdRow = typeof households.$inferSelect;
type MemberRow = typeof churchMembers.$inferSelect;

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) {
    return { ok: false, error: "A household with that family name already exists in this church." };
  }
  if (/required|must be|too long|permission|cannot/.test(message)) return { ok: false, error: message };
  return { ok: false, error: fallback };
}

async function resolveChurch(churchId?: string | null) {
  const { church, notFound } = await resolveTenant(churchId);
  if (notFound) throw new Error(otherChurchMessage);
  if (!church) throw new Error(missingChurchMessage);
  return church;
}

function memberLink(row: MemberRow): HouseholdMember {
  return {
    memberId: row.id,
    householdRole: normalizeHouseholdRole(row.householdRole),
    fullName: fullNameOf(row),
    permanentMemberNo: row.permanentMemberNo,
  };
}

/** Assemble one household record from its row and the member rows linked to it. */
function toRecord(row: HouseholdRow, linked: MemberRow[]): HouseholdRecord {
  const members = sortHouseholdMembers(linked.map(memberLink));
  const head = row.headMemberId ? linked.find((entry) => entry.id === row.headMemberId) : undefined;
  return {
    id: row.id,
    churchId: row.churchId,
    familyName: row.familyName,
    headMemberId: row.headMemberId ?? undefined,
    headMemberName: head ? fullNameOf(head) : undefined,
    address: row.address ?? undefined,
    notes: row.notes ?? undefined,
    members,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Every family of one church, head first inside each, with its members linked. */
export async function listHouseholds(churchId?: string | null): Promise<HouseholdRecord[]> {
  const church = await resolveChurch(churchId);
  const db = await getDb();
  const rows = await db
    .select()
    .from(households)
    .where(eq(households.churchId, church.id));
  const linked = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, church.id), isNotNull(churchMembers.householdId)));
  const byHousehold = new Map<string, MemberRow[]>();
  for (const member of linked) {
    const key = member.householdId;
    if (!key) continue;
    const list = byHousehold.get(key) ?? [];
    list.push(member);
    byHousehold.set(key, list);
  }
  return rows
    .map((row) => toRecord(row, byHousehold.get(row.id) ?? []))
    .sort((a, b) => a.familyName.localeCompare(b.familyName));
}

/** One family, or `undefined` when the id is not this church's family. */
export async function getHousehold(id: string, churchId?: string | null): Promise<HouseholdRecord | undefined> {
  const church = await resolveChurch(churchId);
  const db = await getDb();
  const [row] = await db
    .select()
    .from(households)
    .where(and(eq(households.churchId, church.id), eq(households.id, id)))
    .limit(1);
  if (!row) return undefined;
  const linked = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.householdId, id)));
  return toRecord(row, linked);
}

/** The family a member belongs to, when they are linked to one. */
export async function householdForMember(
  memberId: string,
  churchId?: string | null,
): Promise<HouseholdRecord | undefined> {
  const church = await resolveChurch(churchId);
  const db = await getDb();
  const [member] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.id, memberId)))
    .limit(1);
  if (!member?.householdId) return undefined;
  return getHousehold(member.householdId, church.id);
}

async function nextHouseholdId(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db.select({ id: households.id }).from(households).where(eq(households.churchId, churchId));
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatHouseholdId(slug, sequence))) sequence += 1;
  return formatHouseholdId(slug, sequence);
}

/**
 * A head must be one of this church's own members. The foreign key alone would
 * accept another tenant's member id, so the church id is checked here too.
 */
async function assertHeadIsThisChurchMember(headMemberId: string, churchId: string): Promise<void> {
  const db = await getDb();
  const [row] = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, churchId), eq(churchMembers.id, headMemberId)))
    .limit(1);
  if (!row) throw new Error("The chosen head of family is not a member of this church.");
}

function draftOf(input: HouseholdDraft): HouseholdDraft {
  return {
    familyName: normalizeFamilyName(input.familyName),
    address: input.address?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    headMemberId: input.headMemberId?.trim() || undefined,
  };
}

export async function createHousehold(
  input: HouseholdDraft,
  churchId?: string | null,
): Promise<HouseholdsResult<HouseholdRecord>> {
  try {
    const church = await resolveChurch(churchId);
    const draft = draftOf(input);
    const message = firstHouseholdDraftError(validateHouseholdDraft(draft));
    if (message) return { ok: false, error: message };
    if (draft.headMemberId) await assertHeadIsThisChurchMember(draft.headMemberId, church.id);

    const db = await getDb();
    const id = await nextHouseholdId(church.id, church.slug);
    await db.insert(households).values({
      id,
      churchId: church.id,
      familyName: draft.familyName,
      headMemberId: draft.headMemberId ?? null,
      address: draft.address ?? null,
      notes: draft.notes ?? null,
    });

    // The head is a member of the family, so linking the two keeps the profile
    // and the household telling the same story from the first save.
    if (draft.headMemberId) {
      await db
        .update(churchMembers)
        .set({ householdId: id, householdRole: "head" })
        .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.id, draft.headMemberId)));
    }

    const record = await getHousehold(id, church.id);
    if (!record) return { ok: false, error: "The household was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "create",
        entity: "households",
        entityId: id,
        churchId: church.id,
        summary: `Created household "${record.familyName}"`,
        after: { family_name: record.familyName, head_member_id: record.headMemberId ?? null },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the household. Try again.");
  }
}

export async function updateHousehold(
  id: string,
  changes: HouseholdChange,
  churchId?: string | null,
): Promise<HouseholdsResult<HouseholdRecord>> {
  try {
    const church = await resolveChurch(churchId);
    const db = await getDb();
    const [before] = await db
      .select()
      .from(households)
      .where(and(eq(households.churchId, church.id), eq(households.id, id)))
      .limit(1);
    if (!before) return { ok: false, error: "That household no longer exists in this church." };

    const set: Partial<typeof households.$inferInsert> = {};
    if (changes.familyName !== undefined) {
      const name = normalizeFamilyName(changes.familyName);
      const message = firstHouseholdDraftError(validateHouseholdDraft({ familyName: name }));
      if (message) return { ok: false, error: message };
      set.familyName = name;
    }
    if (changes.address !== undefined) set.address = changes.address.trim() || null;
    if (changes.notes !== undefined) set.notes = changes.notes.trim() || null;
    if (changes.headMemberId !== undefined) {
      const head = changes.headMemberId?.trim() || null;
      if (head) await assertHeadIsThisChurchMember(head, church.id);
      set.headMemberId = head;
    }
    if (Object.keys(set).length === 0) return { ok: false, error: "There is nothing to change." };

    set.updatedAt = new Date().toISOString();
    await db.update(households).set(set).where(eq(households.id, id));

    // A new head joins the family as its head; the old head stays a member.
    if (set.headMemberId) {
      await db
        .update(churchMembers)
        .set({ householdId: id, householdRole: "head" })
        .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.id, set.headMemberId)));
    }

    const record = await getHousehold(id, church.id);
    if (!record) return { ok: false, error: "The household was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "households",
        entityId: id,
        churchId: church.id,
        summary: `Updated household "${record.familyName}"`,
        before: { family_name: before.familyName, head_member_id: before.headMemberId },
        after: { family_name: record.familyName, head_member_id: record.headMemberId ?? null },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: record, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the household. Try again.");
  }
}

/**
 * Removing a family never removes a person: the members are unlinked first and
 * their rows stay exactly as they were, which is the rule the roadmap promises.
 */
export async function deleteHousehold(
  id: string,
  churchId?: string | null,
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  try {
    const church = await resolveChurch(churchId);
    const db = await getDb();
    const [before] = await db
      .select()
      .from(households)
      .where(and(eq(households.churchId, church.id), eq(households.id, id)))
      .limit(1);
    if (!before) return { ok: false, error: "That household no longer exists in this church." };

    await db
      .update(churchMembers)
      .set({ householdId: null, householdRole: null })
      .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.householdId, id)));
    await db.delete(households).where(eq(households.id, id));

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "delete",
        entity: "households",
        entityId: id,
        churchId: church.id,
        summary: `Deleted household "${before.familyName}" — members kept, unlinked`,
        before: { family_name: before.familyName },
      });
    } catch {
      warning = "Deleted, but the audit entry could not be written.";
    }
    return warning ? { ok: true, warning } : { ok: true };
  } catch (error) {
    return fail(error, "Could not delete the household. Try again.");
  }
}

/**
 * Link a member to a family, or unlink them with `householdId: null`.
 *
 * Both the member and the household must belong to the acting church; a member
 * already in another family is moved rather than left in two at once.
 */
export async function assignMemberToHousehold(
  memberId: string,
  householdId: string | null,
  role: string | null,
  churchId?: string | null,
): Promise<HouseholdsResult<HouseholdRecord | null>> {
  try {
    const church = await resolveChurch(churchId);
    const db = await getDb();
    const [member] = await db
      .select()
      .from(churchMembers)
      .where(and(eq(churchMembers.churchId, church.id), eq(churchMembers.id, memberId)))
      .limit(1);
    if (!member) return { ok: false, error: "That member is not in this church." };

    if (!householdId) {
      await db
        .update(churchMembers)
        .set({ householdId: null, householdRole: null })
        .where(eq(churchMembers.id, memberId));
      return { ok: true, data: null };
    }

    const [family] = await db
      .select()
      .from(households)
      .where(and(eq(households.churchId, church.id), eq(households.id, householdId)))
      .limit(1);
    if (!family) return { ok: false, error: "That household is not in this church." };

    const householdRole = normalizeHouseholdRole(role);
    await db
      .update(churchMembers)
      .set({ householdId, householdRole })
      .where(eq(churchMembers.id, memberId));

    // The first person marked head becomes the household's head of family.
    if (householdRole === "head" && !family.headMemberId) {
      await db.update(households).set({ headMemberId: memberId }).where(eq(households.id, householdId));
    }

    const record = await getHousehold(householdId, church.id);
    if (!record) return { ok: false, error: "The link was saved but the household could not be read back." };
    return { ok: true, data: record };
  } catch (error) {
    return fail(error, "Could not link the member to the household. Try again.");
  }
}
