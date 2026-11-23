import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchMembers, memberMilestones } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  certificateYear,
  duplicateRuleError,
  firstMilestoneError,
  formatCertificateNo,
  formatMilestoneId,
  journeyRuleError,
  normalizeMilestoneKind,
  sortMilestones,
  validateMilestoneDraft,
  type MilestoneDraft,
  type MilestoneKind,
  type MilestoneRecord,
} from "./certificates-directory";

// Server-only database work for spiritual milestones and certificates.
// Every read and write filters by ONE church id resolved by the shared tenant
// rule, and every member id is checked against that same church, so a
// milestone can never be attached to another tenant's member.
// Never import this from a route/component file.

export type CertificatesResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

type MilestoneRow = typeof memberMilestones.$inferSelect;

/** A milestone as the screen sees it, with the member it belongs to. */
export type MilestoneWithMember = MilestoneRecord & {
  memberName: string;
  permanentMemberNo: string;
};

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) return { ok: false, error: "That certificate number is already in use." };
  if (/required|must be|too long|cannot|already|before|after|future/.test(message)) return { ok: false, error: message };
  return { ok: false, error: fallback };
}

async function resolveChurch(churchId?: string | null) {
  const { church, notFound } = await resolveTenant(churchId);
  if (notFound) throw new Error(otherChurchMessage);
  if (!church) throw new Error(missingChurchMessage);
  return church;
}

function toRecord(row: MilestoneRow): MilestoneRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    memberId: row.memberId,
    kind: normalizeMilestoneKind(row.kind),
    occurredOn: row.occurredOn,
    officiant: row.officiant ?? undefined,
    location: row.location ?? undefined,
    witness: row.witness ?? undefined,
    notes: row.notes ?? undefined,
    certificateNo: row.certificateNo ?? undefined,
    issuedAt: row.issuedAt ?? undefined,
    createdAt: row.createdAt,
  };
}

function nameOf(row: { title: string | null; firstName: string; lastName: string }): string {
  return [row.title, row.firstName, row.lastName]
    .filter((part) => part && part.trim())
    .join(" ");
}

/** Every milestone of one church, newest journey first. */
export async function listMilestones(churchId?: string | null): Promise<MilestoneWithMember[]> {
  const church = await resolveChurch(churchId);
  const db = await getDb();
  const rows = await db
    .select({ milestone: memberMilestones, member: churchMembers })
    .from(memberMilestones)
    .innerJoin(churchMembers, eq(churchMembers.id, memberMilestones.memberId))
    .where(and(eq(memberMilestones.churchId, church.id), eq(churchMembers.churchId, church.id)));
  return sortMilestones(
    rows.map((row) => ({
      ...toRecord(row.milestone),
      memberName: nameOf(row.member),
      permanentMemberNo: row.member.permanentMemberNo,
    })),
  );
}

/** The journey of one member, oldest step first. */
export async function milestonesForMember(
  memberId: string,
  churchId?: string | null,
): Promise<MilestoneRecord[]> {
  const church = await resolveChurch(churchId);
  const db = await getDb();
  const rows = await db
    .select()
    .from(memberMilestones)
    .where(and(eq(memberMilestones.churchId, church.id), eq(memberMilestones.memberId, memberId)));
  return sortMilestones(rows.map(toRecord));
}

async function assertMemberInChurch(memberId: string, churchId: string): Promise<void> {
  const db = await getDb();
  const [row] = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(and(eq(churchMembers.churchId, churchId), eq(churchMembers.id, memberId)))
    .limit(1);
  if (!row) throw new Error("That member is not in this church.");
}

async function nextMilestoneId(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db
    .select({ id: memberMilestones.id })
    .from(memberMilestones)
    .where(eq(memberMilestones.churchId, churchId));
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatMilestoneId(slug, sequence))) sequence += 1;
  return formatMilestoneId(slug, sequence);
}

export async function createMilestone(
  memberId: string,
  draft: MilestoneDraft,
  churchId?: string | null,
): Promise<CertificatesResult<MilestoneRecord>> {
  try {
    const church = await resolveChurch(churchId);
    await assertMemberInChurch(memberId, church.id);

    const clean: MilestoneDraft = {
      kind: normalizeMilestoneKind(draft.kind),
      occurredOn: draft.occurredOn,
      officiant: draft.officiant?.trim() || undefined,
      location: draft.location?.trim() || undefined,
      witness: draft.witness?.trim() || undefined,
      notes: draft.notes?.trim() || undefined,
    };
    const message = firstMilestoneError(validateMilestoneDraft(clean));
    if (message) return { ok: false, error: message };

    const existing = await milestonesForMember(memberId, church.id);
    const duplicate = duplicateRuleError(clean, existing);
    if (duplicate) return { ok: false, error: duplicate };
    const journey = journeyRuleError(clean.kind, clean.occurredOn, existing);
    if (journey) return { ok: false, error: journey };

    const db = await getDb();
    const id = await nextMilestoneId(church.id, church.slug);
    await db.insert(memberMilestones).values({
      id,
      churchId: church.id,
      memberId,
      kind: clean.kind,
      occurredOn: clean.occurredOn,
      officiant: clean.officiant ?? null,
      location: clean.location ?? null,
      witness: clean.witness ?? null,
      notes: clean.notes ?? null,
    });

    const [saved] = await db.select().from(memberMilestones).where(eq(memberMilestones.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The milestone was saved but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "create",
        entity: "member_milestones",
        entityId: id,
        churchId: church.id,
        summary: `Recorded ${clean.kind} on ${clean.occurredOn}`,
        after: { kind: clean.kind, occurred_on: clean.occurredOn, officiant: clean.officiant ?? null },
      });
    } catch {
      warning = "Saved, but the audit entry could not be written.";
    }
    return { ok: true, data: toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the milestone. Try again.");
  }
}

/**
 * Issue the certificate for a milestone. A certificate is issued once: the
 * number and the date stay with the record from then on, so a reprint shows the
 * same number as the paper in the family's hands.
 */
export async function issueCertificate(
  id: string,
  churchId?: string | null,
): Promise<CertificatesResult<MilestoneRecord>> {
  try {
    const church = await resolveChurch(churchId);
    const db = await getDb();
    const [before] = await db
      .select()
      .from(memberMilestones)
      .where(and(eq(memberMilestones.churchId, church.id), eq(memberMilestones.id, id)))
      .limit(1);
    if (!before) return { ok: false, error: "That milestone no longer exists in this church." };
    if (before.certificateNo) return { ok: false, error: `This certificate was already issued as ${before.certificateNo}.` };

    const kind = normalizeMilestoneKind(before.kind) as MilestoneKind;
    const year = certificateYear(before.occurredOn);
    const issued = await db
      .select({ id: memberMilestones.id, certificateNo: memberMilestones.certificateNo })
      .from(memberMilestones)
      .where(eq(memberMilestones.churchId, church.id));
    let sequence = 1;
    while (issued.some((row) => row.certificateNo === formatCertificateNo(kind, sequence, year))) {
      sequence += 1;
    }
    const certificateNo = formatCertificateNo(kind, sequence, year);
    const issuedAt = new Date().toISOString();

    await db
      .update(memberMilestones)
      .set({ certificateNo, issuedAt, updatedAt: issuedAt })
      .where(eq(memberMilestones.id, id));

    const [saved] = await db.select().from(memberMilestones).where(eq(memberMilestones.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The certificate was issued but could not be read back." };

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "member_milestones",
        entityId: id,
        churchId: church.id,
        summary: `Issued certificate ${certificateNo}`,
        before: { certificate_no: before.certificateNo },
        after: { certificate_no: certificateNo },
      });
    } catch {
      warning = "Issued, but the audit entry could not be written.";
    }
    return { ok: true, data: toRecord(saved), ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not issue the certificate. Try again.");
  }
}

/** Remove a milestone that was entered by mistake. An issued certificate stays. */
export async function deleteMilestone(
  id: string,
  churchId?: string | null,
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  try {
    const church = await resolveChurch(churchId);
    const db = await getDb();
    const [before] = await db
      .select()
      .from(memberMilestones)
      .where(and(eq(memberMilestones.churchId, church.id), eq(memberMilestones.id, id)))
      .limit(1);
    if (!before) return { ok: false, error: "That milestone no longer exists in this church." };
    if (before.certificateNo) {
      return { ok: false, error: "A certificate was already issued from this record, so it cannot be deleted." };
    }

    await db.delete(memberMilestones).where(eq(memberMilestones.id, id));

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "delete",
        entity: "member_milestones",
        entityId: id,
        churchId: church.id,
        summary: `Removed ${before.kind} on ${before.occurredOn}`,
        before: { kind: before.kind, occurred_on: before.occurredOn },
      });
    } catch {
      warning = "Deleted, but the audit entry could not be written.";
    }
    return warning ? { ok: true, warning } : { ok: true };
  } catch (error) {
    return fail(error, "Could not delete the milestone. Try again.");
  }
}
