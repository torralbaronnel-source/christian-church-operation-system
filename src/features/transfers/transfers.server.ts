import { and, eq, ne, or } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, churchMembers, districts, memberMilestones, memberTransfers } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { ownsRecordOf } from "@/lib/church-scope.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  acceptanceRuleError,
  canCancel,
  canClear,
  canDecide,
  clearanceRuleError,
  destinationRuleError,
  formatTransferId,
  normalizeTransferStatus,
  sortTransfers,
  validateTransferDraft,
  type TransferDraft,
  type TransferRecord,
} from "./transfers-directory";

// Server-only database work for member transfers between churches.
//
// A transfer row belongs to the SENDING church, and the receiving church sees
// it through `toChurchId`. Every query below therefore matches either column,
// never neither, so a third church never sees another pair's request.
// Never import this from a route/component file.

export type TransfersResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

type TransferRow = typeof memberTransfers.$inferSelect;

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (/required|must be|cannot|already|not in this church|no longer/.test(message)) {
    return { ok: false, error: message };
  }
  return { ok: false, error: fallback };
}

async function actingChurch(churchId?: string | null) {
  const { church, notFound, ambiguous } = await resolveTenant(churchId);
  if (notFound) throw new Error(otherChurchMessage);
  if (ambiguous) throw new Error("Pick a church first.");
  if (!church) throw new Error(missingChurchMessage);
  return church;
}

/**
 * Where a church stands at the district level, or `null` when it has not been
 * placed yet. Read from the database here rather than carried on the request,
 * so a form cannot name a district it does not belong to.
 */
async function districtOf(churchId: string): Promise<{ id: string | null; name: string | null }> {
  const db = await getDb();
  const [row] = await db
    .select({ districtId: churches.districtId })
    .from(churches)
    .where(eq(churches.id, churchId))
    .limit(1);
  const districtId = row?.districtId ?? null;
  if (!districtId) return { id: null, name: null };
  const [district] = await db
    .select({ name: districts.name })
    .from(districts)
    .where(eq(districts.id, districtId))
    .limit(1);
  return { id: districtId, name: district?.name ?? null };
}

/**
 * Every church a member could move to — the churches in THIS church's district.
 *
 * Not the whole platform: a district is the group whose pastors know each other's
 * people. `districtId` comes from the database, so a church placed in no district
 * is offered nobody until the platform team places it.
 */
export async function destinationChurches(churchId?: string | null): Promise<{ id: string; name: string; slug: string }[]> {
  const church = await actingChurch(churchId);
  const { id: districtId } = await districtOf(church.id);
  if (!districtId) return [];
  const db = await getDb();
  const rows = await db
    .select({ id: churches.id, name: churches.name, slug: churches.slug })
    .from(churches)
    .where(and(eq(churches.districtId, districtId), ne(churches.id, church.id)));
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The transfers this church takes part in, in either direction.
 * `churchId` is the tenant the session belongs to; both columns are checked so
 * the sending and receiving church each see the same request once.
 */
export async function listTransfers(churchId?: string | null): Promise<TransferRecord[]> {
  const church = await actingChurch(churchId);
  const db = await getDb();
  const rows = await db
    .select({ transfer: memberTransfers, member: churchMembers, from: churches })
    .from(memberTransfers)
    .innerJoin(churchMembers, eq(churchMembers.id, memberTransfers.memberId))
    .innerJoin(churches, eq(churches.id, memberTransfers.churchId))
    .where(or(eq(memberTransfers.churchId, church.id), eq(memberTransfers.toChurchId, church.id)));

  const destinations = await db.select({ id: churches.id, name: churches.name }).from(churches);
  const names = new Map(destinations.map((row) => [row.id, row.name]));

  return sortTransfers(
    rows.map((row) => ({
      id: row.transfer.id,
      churchId: row.transfer.churchId,
      fromChurchName: row.from.name,
      toChurchId: row.transfer.toChurchId,
      toChurchName: names.get(row.transfer.toChurchId) ?? row.transfer.toChurchId,
      memberId: row.transfer.memberId,
      memberName: [row.member.title, row.member.firstName, row.member.lastName]
        .filter((part) => part && part.trim())
        .join(" "),
      permanentMemberNo: row.member.permanentMemberNo,
      reason: row.transfer.reason ?? undefined,
      status: normalizeTransferStatus(row.transfer.status),
      requestedBy: row.transfer.requestedBy ?? undefined,
      effectiveOn: row.transfer.effectiveOn ?? undefined,
      clearedBy: row.transfer.clearedBy ?? undefined,
      clearedAt: row.transfer.clearedAt ?? undefined,
      decidedBy: row.transfer.decidedBy ?? undefined,
      decidedAt: row.transfer.decidedAt ?? undefined,
      decisionNote: row.transfer.decisionNote ?? undefined,
      createdAt: row.transfer.createdAt,
    })),
  );
}

async function readTransfer(id: string, churchId: string) {
  const db = await getDb();
  const [row] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
  if (!row) return undefined;
  // Only the two churches in the transfer may read or change it.
  if (row.churchId !== churchId && row.toChurchId !== churchId) return undefined;
  return row;
}

async function toRecord(row: TransferRow): Promise<TransferRecord> {
  const db = await getDb();
  const [member] = await db.select().from(churchMembers).where(eq(churchMembers.id, row.memberId)).limit(1);
  const [from] = await db.select({ id: churches.id, name: churches.name }).from(churches).where(eq(churches.id, row.churchId)).limit(1);
  const [to] = await db.select({ id: churches.id, name: churches.name }).from(churches).where(eq(churches.id, row.toChurchId)).limit(1);
  return {
    id: row.id,
    churchId: row.churchId,
    fromChurchName: from?.name ?? row.churchId,
    toChurchId: row.toChurchId,
    toChurchName: to?.name ?? row.toChurchId,
    memberId: row.memberId,
    memberName: member
      ? [member.title, member.firstName, member.lastName].filter((part) => part && part.trim()).join(" ")
      : row.memberId,
    permanentMemberNo: member?.permanentMemberNo ?? "",
    reason: row.reason ?? undefined,
    status: normalizeTransferStatus(row.status),
    requestedBy: row.requestedBy ?? undefined,
    effectiveOn: row.effectiveOn ?? undefined,
    clearedBy: row.clearedBy ?? undefined,
    clearedAt: row.clearedAt ?? undefined,
    decidedBy: row.decidedBy ?? undefined,
    decidedAt: row.decidedAt ?? undefined,
    decisionNote: row.decisionNote ?? undefined,
    createdAt: row.createdAt,
  };
}

/** Step 1 — the sending church asks for the member to move. */
export async function requestTransfer(
  draft: TransferDraft,
  actor: string,
  churchId?: string | null,
): Promise<TransfersResult<TransferRecord>> {
  try {
    const church = await actingChurch(churchId);
    const message = validateTransferDraft(draft);
    if (message) return { ok: false, error: message };
    const db = await getDb();
    // The member may stand on this church's own roll, or on a daughter church's
    // roll this church owns through the stored mother link. A church named in the
    // request never widens that: the link is read from the database.
    const [member] = await db
      .select()
      .from(churchMembers)
      .where(eq(churchMembers.id, draft.memberId))
      .limit(1);
    if (!member) return { ok: false, error: "That member is no longer on the platform." };
    if (member.churchId !== church.id) {
      const owns = await ownsRecordOf({
        viewerChurchId: church.id,
        recordChurchId: member.churchId,
        viewerName: church.name,
      });
      if (!owns.owns) {
        // Name the roll she stands on: "not in this church" is what left the
        // office guessing which church actually holds her.
        const [home] = await db
          .select({ name: churches.name })
          .from(churches)
          .where(eq(churches.id, member.churchId))
          .limit(1);
        const who = [member.firstName, member.lastName].filter(Boolean).join(" ") || "That member";
        return {
          ok: false,
          error: `${who} stands on ${home?.name ?? "another church"}'s roll, and ${church.name} is not that church's mother church.`,
        };
      }
    }
    if (draft.toChurchId === member.churchId) {
      return { ok: false, error: "That person already belongs to that church." };
    }
    // The request belongs to the church the member stands on, so that church
    // holds it and only that church can clear her.
    const sending = member.churchId === church.id ? church : await actingChurch(member.churchId);
    const [target] = await db.select().from(churches).where(eq(churches.id, draft.toChurchId)).limit(1);
    if (!target) return { ok: false, error: "That church is not on this platform." };

    // The district line, checked from the database on both sides. The sending
    // church is the one that holds the member, so that is the district whose
    // sisters are reachable — a mother church in another district cannot lend
    // its reach to a daughter that sits somewhere else.
    const from = await districtOf(sending.id);
    const districtError = destinationRuleError({
      fromChurchName: sending.name,
      fromDistrictName: from.name,
      fromDistrictId: from.id,
      toChurchName: target.name,
      toDistrictId: target.districtId ?? null,
    });
    if (districtError) return { ok: false, error: districtError };

    // One open request per member, so two churches cannot both claim them.
    const open = await db
      .select({ id: memberTransfers.id, status: memberTransfers.status })
      .from(memberTransfers)
      .where(eq(memberTransfers.memberId, draft.memberId));
    if (open.some((row) => row.status === "requested" || row.status === "cleared")) {
      return { ok: false, error: "This member already has a transfer in progress." };
    }

    const existing = await db.select({ id: memberTransfers.id }).from(memberTransfers);
    const id = formatTransferId(sending.slug, existing.length + 1);
    await db.insert(memberTransfers).values({
      id,
      churchId: sending.id,
      toChurchId: target.id,
      memberId: draft.memberId,
      reason: draft.reason?.trim() || null,
      status: "requested",
      requestedBy: actor,
      effectiveOn: draft.effectiveOn || null,
    });

    const [saved] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The request was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "create",
        entity: "member_transfers",
        entityId: id,
        churchId: church.id,
        summary: `Transfer requested for ${member.permanentMemberNo} to ${target.name}`,
        after: { status: "requested", to_church_id: target.id },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: await toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not request the transfer. Try again.");
  }
}

/** Step 2 — the sending pastor confirms the member is in good standing. */
export async function clearTransfer(
  id: string,
  actor: string,
  churchId?: string | null,
): Promise<TransfersResult<TransferRecord>> {
  try {
    const church = await actingChurch(churchId);
    const before = await readTransfer(id, church.id);
    if (!before) return { ok: false, error: "That transfer is not yours to clear." };
    const record = await toRecord(before);
    if (!canClear(record, church.id)) return { ok: false, error: clearanceRuleError(record) ?? "This transfer cannot be cleared." };

    const clearedAt = new Date().toISOString();
    const db = await getDb();
    await db
      .update(memberTransfers)
      .set({ status: "cleared", clearedBy: actor, clearedAt, updatedAt: clearedAt })
      .where(eq(memberTransfers.id, id));

    const [saved] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The clearance was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "member_transfers",
        entityId: id,
        churchId: church.id,
        summary: `Transfer cleared by ${actor}`,
        before: { status: "requested" },
        after: { status: "cleared" },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: await toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not clear the transfer. Try again.");
  }
}

/**
 * Step 3 — the receiving church accepts. The member is copied into the
 * receiving church with a fresh permanent number (numbers are per-church), the
 * milestones follow, and the sending row is marked inactive rather than deleted,
 * so the sending church keeps the history it is responsible for.
 */
export async function acceptTransfer(
  id: string,
  actor: string,
  churchId?: string | null,
): Promise<TransfersResult<TransferRecord>> {
  try {
    const church = await actingChurch(churchId);
    const before = await readTransfer(id, church.id);
    if (!before) return { ok: false, error: "That transfer is not yours to settle." };
    const record = await toRecord(before);
    if (!canDecide(record, church.id)) return { ok: false, error: "Only the receiving church can accept this transfer." };
    const rule = acceptanceRuleError(record);
    if (rule) return { ok: false, error: rule };

    const db = await getDb();
    const [member] = await db.select().from(churchMembers).where(eq(churchMembers.id, before.memberId)).limit(1);
    if (!member) return { ok: false, error: "The member record no longer exists." };

    // The copy into the receiving church. The permanent number is issued from
    // that church's own counter, because numbering is per-church.
    const numbers = await db
      .select({ permanentMemberNo: churchMembers.permanentMemberNo })
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id));
    const highest = numbers.reduce((top, row) => {
      const match = row.permanentMemberNo.match(/CCOS-(\d{4})-(\d+)/);
      return match?.[2] ? Math.max(top, Number(match[2])) : top;
    }, 0);
    const year = member.permanentMemberNo.match(/CCOS-(\d{4})/)?.[1] ?? "2026";
    const newNo = `CCOS-${year}-${String(highest + 1).padStart(5, "0")}`;
    const newId = `mem_${church.slug.slice(0, 12)}_${String(numbers.length + 1).padStart(3, "0")}`;

    await db.insert(churchMembers).values({
      ...member,
      id: newId,
      churchId: church.id,
      permanentMemberNo: newNo,
      status: "active",
      householdId: null,
      householdRole: null,
    });

    // The milestones follow the person, keeping their dates and certificates.
    const milestones = await db
      .select()
      .from(memberMilestones)
      .where(eq(memberMilestones.memberId, before.memberId));
    for (const step of milestones) {
      const certNo = step.certificateNo
        ? `${step.certificateNo}-T${numbers.length}`
        : null;
      await db.insert(memberMilestones).values({
        ...step,
        id: `${step.id}_t${numbers.length}`,
        churchId: church.id,
        memberId: newId,
        certificateNo: certNo,
      });
    }

    await db
      .update(churchMembers)
      .set({ status: "inactive" })
      .where(eq(churchMembers.id, before.memberId));

    const decidedAt = new Date().toISOString();
    await db
      .update(memberTransfers)
      .set({ status: "accepted", decidedBy: actor, decidedAt, updatedAt: decidedAt })
      .where(eq(memberTransfers.id, id));

    const [saved] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The transfer was accepted but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "member_transfers",
        entityId: id,
        churchId: church.id,
        summary: `Accepted ${member.permanentMemberNo} as ${newNo} from ${record.fromChurchName}`,
        before: { status: "cleared" },
        after: { status: "accepted", new_member_no: newNo },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: await toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not accept the transfer. Try again.");
  }
}

/** Step 3 (the other answer) — the receiving church declines, and says why. */
export async function declineTransfer(
  id: string,
  actor: string,
  note: string,
  churchId?: string | null,
): Promise<TransfersResult<TransferRecord>> {
  try {
    const church = await actingChurch(churchId);
    const before = await readTransfer(id, church.id);
    if (!before) return { ok: false, error: "That transfer is not yours to settle." };
    if (!note.trim()) return { ok: false, error: "Say why the transfer is declined." };
    const record = await toRecord(before);
    if (!canDecide(record, church.id)) return { ok: false, error: "Only the receiving church can decline this transfer." };

    const decidedAt = new Date().toISOString();
    const db = await getDb();
    await db
      .update(memberTransfers)
      .set({ status: "declined", decidedBy: actor, decidedAt, decisionNote: note.trim(), updatedAt: decidedAt })
      .where(eq(memberTransfers.id, id));

    const [saved] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The decision was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "member_transfers",
        entityId: id,
        churchId: church.id,
        summary: `Transfer declined: ${note.trim()}`,
        before: { status: record.status },
        after: { status: "declined" },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: await toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not decline the transfer. Try again.");
  }
}

/** The sending church withdraws a request nobody has settled yet. */
export async function cancelTransfer(
  id: string,
  actor: string,
  churchId?: string | null,
): Promise<TransfersResult<TransferRecord>> {
  try {
    const church = await actingChurch(churchId);
    const before = await readTransfer(id, church.id);
    if (!before) return { ok: false, error: "That transfer is not yours to cancel." };
    const record = await toRecord(before);
    if (!canCancel(record, church.id)) return { ok: false, error: "This transfer is already settled." };

    const decidedAt = new Date().toISOString();
    const db = await getDb();
    await db
      .update(memberTransfers)
      .set({ status: "cancelled", decidedBy: actor, decidedAt, updatedAt: decidedAt })
      .where(eq(memberTransfers.id, id));

    const [saved] = await db.select().from(memberTransfers).where(eq(memberTransfers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The cancellation was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "member_transfers",
        entityId: id,
        churchId: church.id,
        summary: `Transfer cancelled by ${actor}`,
        before: { status: record.status },
        after: { status: "cancelled" },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: await toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not cancel the transfer. Try again.");
  }
}
