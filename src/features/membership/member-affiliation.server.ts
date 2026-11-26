import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchMembers, churches, memberAffiliations, organizations } from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  affiliationRoleVerdict,
  affiliationVerdict,
  type AffiliationRole,
} from "./member-affiliation-directory";

// Server-only work for the central membership registry.
//
// The rules live in `member-affiliation-directory.ts`; this file is the part
// that touches Turso. Two invariants hold throughout:
//
//   1. A member is never duplicated. Affiliating a person to a second church
//      writes one row in `member_affiliations` and leaves their `church_members`
//      row, member number and own church exactly where they are.
//   2. A tie is never deleted. Ending one writes `ended_on` and `status`, so the
//      history of where a person belonged survives.

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function now(): string {
  return new Date().toISOString();
}

/**
 * The audit actor, present only when there is one.
 *
 * `exactOptionalPropertyTypes` refuses an explicit `undefined`, so the field is
 * spread in rather than set to `undefined`.
 */
function auditActor(actor: string | undefined): { actor?: string } {
  return actor ? { actor } : {};
}

export type MemberAffiliationView = {
  id: string;
  memberId: string;
  memberName: string;
  memberNumber: string;
  memberChurchId: string;
  memberChurchName: string;
  churchId: string;
  churchName: string;
  role: string;
  status: string;
  startedOn: string | null;
  endedOn: string | null;
  notes: string | null;
};

export type RegistryPersonRow = {
  id: string;
  name: string;
  number: string;
  churchId: string;
  churchName: string;
};

/**
 * People across every church, for the registry's search box.
 *
 * One read, capped, ordered by name so the list is stable between loads. The
 * registry shows who a person is and which church holds their record; it does
 * not expose pastoral or financial detail.
 */
export async function listRegistryPeople(limit = 100): Promise<RegistryPersonRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: churchMembers.id,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      number: churchMembers.permanentMemberNo,
      churchId: churchMembers.churchId,
      churchName: churches.name,
    })
    .from(churchMembers)
    .leftJoin(churches, eq(churchMembers.churchId, churches.id))
    .orderBy(asc(churchMembers.lastName), asc(churchMembers.firstName))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    name: `${row.firstName} ${row.lastName}`.trim(),
    number: row.number,
    churchId: row.churchId,
    churchName: row.churchName ?? row.churchId,
  }));
}

/** Every live tie held by a member, across all churches. */
export async function listMemberAffiliations(memberId: string): Promise<MemberAffiliationView[]> {
  const db = await getDb();
  const memberRows = await db
    .select({
      memberId: churchMembers.id,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      memberNumber: churchMembers.permanentMemberNo,
      memberChurchId: churchMembers.churchId,
      memberChurchName: churches.name,
    })
    .from(churchMembers)
    .leftJoin(churches, eq(churchMembers.churchId, churches.id))
    .where(eq(churchMembers.id, memberId))
    .limit(1);
  if (memberRows.length === 0) throw new Error("That member was not found.");
  const member = memberRows[0]!;

  const rows = await db
    .select({
      id: memberAffiliations.id,
      churchId: memberAffiliations.churchId,
      churchName: churches.name,
      role: memberAffiliations.role,
      status: memberAffiliations.status,
      startedOn: memberAffiliations.startedOn,
      endedOn: memberAffiliations.endedOn,
      notes: memberAffiliations.notes,
    })
    .from(memberAffiliations)
    .leftJoin(churches, eq(memberAffiliations.churchId, churches.id))
    .where(eq(memberAffiliations.memberId, memberId))
    .orderBy(asc(memberAffiliations.role), asc(memberAffiliations.churchId));

  return rows.map((row) => ({
    id: row.id,
    memberId: member.memberId,
    memberName: `${member.firstName} ${member.lastName}`.trim(),
    memberNumber: member.memberNumber,
    memberChurchId: member.memberChurchId,
    memberChurchName: member.memberChurchName ?? member.memberChurchId,
    churchId: row.churchId,
    churchName: row.churchName ?? row.churchId,
    role: row.role,
    status: row.status,
    startedOn: row.startedOn ?? null,
    endedOn: row.endedOn ?? null,
    notes: row.notes ?? null,
  }));
}

/**
 * How many people each church counts, including the ones whose own record lives
 * at another church in the same organization.
 *
 * One grouped read, not one query per church: the registry lists every church
 * in the organization and needs a number beside each.
 */
export async function affiliationCountsByChurch(
  churchIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (churchIds.length === 0) return counts;
  const db = await getDb();
  const rows = await db
    .select({ churchId: memberAffiliations.churchId, total: sql<number>`count(*)` })
    .from(memberAffiliations)
    .where(
      and(
        inArray(memberAffiliations.churchId, churchIds),
        eq(memberAffiliations.status, "active"),
      ),
    )
    .groupBy(memberAffiliations.churchId);
  for (const row of rows) counts.set(row.churchId, Number(row.total ?? 0));
  return counts;
}

/**
 * Tie a member to a second church in the same organization.
 *
 * Refused, in plain words, when the two churches sit in different organizations
 * or either stands outside one -- a branch may not reach into another
 * organization's people. A member's own church is refused too: that tie already
 * exists as their record.
 */
export async function createMemberAffiliation(input: {
  memberId: string;
  churchId: string;
  role?: AffiliationRole;
  startedOn?: string | null;
  notes?: string | null;
  actor?: string;
}): Promise<{ id: string; memberId: string; churchId: string; role: string }> {
  const db = await getDb();
  const memberRows = await db
    .select({
      id: churchMembers.id,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      churchId: churchMembers.churchId,
      organizationId: churches.organizationId,
    })
    .from(churchMembers)
    .leftJoin(churches, eq(churchMembers.churchId, churches.id))
    .where(eq(churchMembers.id, input.memberId))
    .limit(1);
  if (memberRows.length === 0) throw new Error("That member was not found.");
  const member = memberRows[0]!;

  const targetRows = await db
    .select({ id: churches.id, name: churches.name, organizationId: churches.organizationId })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  if (targetRows.length === 0) throw new Error("That church was not found.");
  const target = targetRows[0]!;

  const role: AffiliationRole = input.role ?? "participating";

  const verdict = affiliationVerdict({
    memberChurchId: member.churchId,
    targetChurchId: target.id,
    memberChurchOrganizationId: member.organizationId,
    targetChurchOrganizationId: target.organizationId,
  });
  if (!verdict.ok) throw new Error(verdict.reason);

  const existing = await db
    .select({ role: memberAffiliations.role })
    .from(memberAffiliations)
    .where(
      and(
        eq(memberAffiliations.memberId, input.memberId),
        eq(memberAffiliations.churchId, target.id),
        eq(memberAffiliations.status, "active"),
      ),
    );
  const roleVerdict = affiliationRoleVerdict(
    role,
    existing.map((row) => row.role as AffiliationRole),
  );
  if (!roleVerdict.ok) throw new Error(roleVerdict.reason);

  const id = newId("aff");
  await db.insert(memberAffiliations).values({
    id,
    memberId: input.memberId,
    churchId: target.id,
    role,
    status: "active",
    startedOn: input.startedOn?.trim() || now().slice(0, 10),
    notes: input.notes?.trim() || null,
    updatedAt: now(),
  });
  await writeAudit({
    action: "create",
    entity: "member_affiliations",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Affiliated ${member.firstName} ${member.lastName} with ${target.name} as ${role}.`,
    after: { memberId: input.memberId, churchId: target.id, role },
  });
  return { id, memberId: input.memberId, churchId: target.id, role };
}

/**
 * End a tie. The row stays, marked ended with the date, so the member's history
 * of where they belonged is never rewritten.
 */
export async function endMemberAffiliation(input: {
  affiliationId: string;
  actor?: string;
}): Promise<{ id: string; status: string }> {
  const db = await getDb();
  const rows = await db
    .select({
      id: memberAffiliations.id,
      memberId: memberAffiliations.memberId,
      churchId: memberAffiliations.churchId,
      role: memberAffiliations.role,
      status: memberAffiliations.status,
      memberName: churchMembers.firstName,
    })
    .from(memberAffiliations)
    .leftJoin(churchMembers, eq(memberAffiliations.memberId, churchMembers.id))
    .where(eq(memberAffiliations.id, input.affiliationId))
    .limit(1);
  if (rows.length === 0) throw new Error("That affiliation was not found.");
  const row = rows[0]!;
  if (row.status !== "active") throw new Error("That affiliation has already ended.");

  await db
    .update(memberAffiliations)
    .set({ status: "ended", endedOn: now().slice(0, 10), updatedAt: now() })
    .where(eq(memberAffiliations.id, input.affiliationId));

  await writeAudit({
    action: "update",
    entity: "member_affiliations",
    entityId: input.affiliationId,
    ...auditActor(input.actor),
    summary: `Ended ${row.memberName ?? "a member"}'s ${row.role} affiliation with ${row.churchId}.`,
    before: { status: "active" },
    after: { status: "ended" },
  });
  return { id: input.affiliationId, status: "ended" };
}

/**
 * The churches one organization owns, for the affiliation picker.
 *
 * Only churches inside the member's own organization are offered, so the form
 * cannot propose a tie the rules would refuse.
 */
export async function affiliationTargetsForMember(
  memberId: string,
): Promise<{ organizationId: string | null; organizationName: string | null; churches: { id: string; name: string }[] }> {
  const db = await getDb();
  const memberRows = await db
    .select({ churchId: churchMembers.churchId, organizationId: churches.organizationId })
    .from(churchMembers)
    .leftJoin(churches, eq(churchMembers.churchId, churches.id))
    .where(eq(churchMembers.id, memberId))
    .limit(1);
  if (memberRows.length === 0) throw new Error("That member was not found.");
  const organizationId = memberRows[0]!.organizationId ?? null;
  if (!organizationId) {
    return { organizationId: null, organizationName: null, churches: [] };
  }

  const orgRows = await db
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const churchRows = await db
    .select({ id: churches.id, name: churches.name })
    .from(churches)
    .where(eq(churches.organizationId, organizationId))
    .orderBy(asc(churches.name));

  return {
    organizationId,
    organizationName: orgRows[0]?.name ?? null,
    churches: churchRows.map((row) => ({ id: row.id, name: row.name })),
  };
}
