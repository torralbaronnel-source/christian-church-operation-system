import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { ownsRecordOf, readScope } from "@/lib/church-scope.server";
import { mergeNumberPlan, mergeRollSplit, mergeSummary } from "@/features/organization/record-ownership";
import type { SharedScope } from "@/features/organization/shared-scope";
import { churchEvents, churchMembers, churches, eventCheckins, memberIdentities, memberNumberCounters } from "@/lib/schema";
import {
  attendanceWindowWeeks,
  summarizeAttendance,
  type AttendanceSummary,
  type AttendanceVisit,
} from "./attendance-history-directory";
import { effectiveIdentitiesOf, identityIdForMember } from "@/features/membership/member-identity.server";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { authorizeRequest } from "@/api/guards.server";
import { requestIdentity } from "@/lib/auth-session.server";
import { noteDirectoryExport } from "@/features/privacy/privacy.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { fileMemberIntoHousehold } from "@/features/households/households.server";
import {
  archiveDeniedMessage,
  canArchiveMember,
  canEditMember,
  canEditNotesOnly,
  canReadDirectory,
  canViewPastoralNotes,
  clampPage,
  directoryDeniedMessage,
  dropFoldedTombstones,
  editDeniedMessage,
  firstDraftError,
  formatMemberId,
  formatPermanentMemberNo,
  localDateIso,
  memberPageSize,
  nextSequenceFrom,
  normalizeMinistry,
  pageWindow,
  renumberPlan,
  validateMemberDraft,
  type MemberChange,
  type MemberDraft,
  type MemberInput,
  type MemberRecord,
  type MemberStatus,
} from "./membership-directory";

// Server-only database work for the Church Membership module.
// Every write appends an audit-log row (best effort: a logging failure never
// loses the saved record). Never import this from a route/component file.

export type MembershipResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

type MemberRow = typeof churchMembers.$inferSelect;

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE")) {
    return { ok: false, error: "That permanent member number is already taken." };
  }
  if (/required|must be|Choose|Enter|cannot|permission/.test(message)) {
    return { ok: false, error: message };
  }
  return { ok: false, error: fallback };
}

/**
 * The church a request belongs to, resolved by the shared tenant rule: a named
 * church must exist, and every read and write below filters by its id.
 */
async function resolveChurch(
  churchId?: string | null,
): Promise<{ id: string; slug: string; name: string } | undefined> {
  const { church } = await resolveTenant(churchId);
  return church;
}

/**
 * Is this address already in use by another roll record?
 *
 * One human should be one record, but the platform must never decide that two
 * records sharing an address are one person: families genuinely share one inbox.
 * So this names the other record and returns a sentence; the office joins them in
 * Global Registry when they really are the same person.
 *
 * `sameChurch` includes a match on the open church's own roll, which is how a
 * person typed twice into the same church gets noticed. Creating a record skips it,
 * because the row being checked has just been written and would match itself.
 */
async function sharedAddressWarning(
  db: Awaited<ReturnType<typeof getDb>>,
  mail: string,
  options: { excludeMemberId: string; openChurchId: string; sameChurch: boolean },
): Promise<string | undefined> {
  const [twin] = await db
    .select({
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      churchId: churchMembers.churchId,
      churchName: churches.name,
    })
    .from(churchMembers)
    .innerJoin(churches, eq(churches.id, churchMembers.churchId))
    .where(
      and(
        sql`lower(trim(${churchMembers.email})) = ${mail}`,
        sql`${churchMembers.id} <> ${options.excludeMemberId}`,
        sql`${churchMembers.status} <> 'archived'`,
        options.sameChurch ? undefined : sql`${churchMembers.churchId} <> ${options.openChurchId}`,
      ),
    )
    .limit(1);
  if (!twin) return undefined;

  const person = `${twin.firstName} ${twin.lastName}`.trim();
  if (twin.churchId === options.openChurchId) {
    return `${person} on this church's roll already uses ${mail}. If this is the same person, join the two records in Global Registry instead of keeping both.`;
  }
  return `${mail} is already on ${twin.churchName}'s roll (${person}). If this is the same person, join the two records in Global Registry instead of keeping one here as well.`;
}

/**
 * The SQL half of `dropFoldedTombstones`: keeps a folded copy off the roll.
 *
 * Written as a condition rather than a filter after the fact, because the roll is
 * paged and counted in SQL: dropping a row after the LIMIT would leave a short
 * page and a tile that disagrees with the list it describes.
 *
 * The twin is looked for inside the churches already in view, so a real archive
 * at a church with no shared register is never hidden from that church.
 */
export function foldedTombstoneExclusion(scopeIds: string[]): SQL {
  const scope = sql.join(
    scopeIds.map((id) => sql`${id}`),
    sql`, `,
  );
  return sql`not (${churchMembers.status} = 'archived'
    and ${churchMembers.globalPersonId} is not null
    and exists (
      select 1 from church_members folded_live
       where folded_live.global_person_id = ${churchMembers.globalPersonId}
         and folded_live.id <> ${churchMembers.id}
         and folded_live.status <> 'archived'
         and folded_live.church_id in (${scope})
    ))`;
}

function toRecord(row: MemberRow): MemberRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    permanentMemberNo: row.permanentMemberNo,
    title: row.title ?? undefined,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email ?? undefined,
    phone: row.phone ?? undefined,
    socialMedia: row.socialMedia ?? undefined,
    homeAddress: row.homeAddress ?? undefined,
    birthday: row.birthday ?? undefined,
    civilStatus: row.civilStatus ?? undefined,
    emergencyContact: row.emergencyContact ?? undefined,
    emergencyPhone: row.emergencyPhone ?? undefined,
    householdName: row.householdName ?? undefined,
    familyRole: row.familyRole ?? undefined,
    familyNotes: row.familyNotes ?? undefined,
    status: row.status as MemberStatus,
    firstVisitDate: row.firstVisitDate ?? undefined,
    salvationDate: row.salvationDate ?? undefined,
    waterBaptismDate: row.waterBaptismDate ?? undefined,
    membershipClassDate: row.membershipClassDate ?? undefined,
    ministry: normalizeMinistry(row.ministry),
    servingTitle: row.servingTitle ?? undefined,
    pastoralNotes: row.pastoralNotes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * What a role may actually see. Pastoral notes are stripped for roles the RBAC
 * matrix excludes, so a wrong permission can never leak them to the screen.
 */
export function redactForRole(record: MemberRecord, roleSlug: string): MemberRecord {
  if (canViewPastoralNotes(roleSlug)) return record;
  return { ...record, pastoralNotes: undefined };
}

async function audit(input: {
  action: "create" | "update" | "delete";
  entityId: string;
  churchId: string;
  summary: string;
  before?: Record<string, string | null>;
  after?: Record<string, string | null>;
  actor?: string;
}): Promise<string | undefined> {
  try {
    await writeAudit({
      action: input.action,
      entity: "church_members",
      entityId: input.entityId,
      churchId: input.churchId,
      summary: input.summary,
      before: input.before,
      after: input.after,
      ...(input.actor ? { actor: input.actor } : {}),
    });
    return undefined;
  } catch {
    return "Saved, but the audit log entry could not be written.";
  }
}

/** Only the fields a reviewer cares about, so the log stays readable. */
function snapshot(record: MemberRecord): Record<string, string | null> {
  return {
    "Member No": record.permanentMemberNo,
    Name: [record.title, record.firstName, record.lastName].filter(Boolean).join(" "),
    Status: record.status,
    Ministry: normalizeMinistry(record.ministry) ?? "—",
    Phone: record.phone ?? "—",
    Email: record.email ?? "—",
  };
}

/** Everyone in one church, oldest first, redacted for the caller's role. */
export async function listMembers(
  churchId?: string | null,
  roleSlug = "church-admin",
): Promise<MembershipResult<MemberRecord[]>> {
  try {
    if (!canReadDirectory(roleSlug)) return { ok: false, error: directoryDeniedMessage };
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const db = await getDb();
    const rows = await db
      .select()
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id))
      .orderBy(asc(churchMembers.createdAt));

    return { ok: true, data: rows.map(toRecord).map((record) => redactForRole(record, roleSlug)) };
  } catch (error) {
    return fail(error, "Could not load the member directory. Try again.");
  }
}

/**
 * Renumber this church's roll, when two churches have been joined as one.
 *
 * Two churches under one organization each start their own count, so both may
 * hold `CCOS-2026-00001` and still be perfectly valid — numbers are per church.
 * When their rolls become one roll those numbers collide. This gives every
 * holder after the first a number nobody else has, and moves the church's
 * counter past the new highest number so the next registration cannot collide
 * either.
 *
 * Nothing is deleted and no number is reused: a member who keeps their number
 * keeps it, and a member who moves keeps their year. The moves are written to
 * the audit log, one entry naming what changed.
 */
export async function renumberRoll(
  churchId?: string | null,
  roleSlug = "church-admin",
): Promise<MembershipResult<{ moved: { from: string; to: string }[] }>> {
  try {
    if (!canEditMember(roleSlug)) return { ok: false, error: editDeniedMessage };
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const db = await getDb();
    const rows = await db
      .select({
        id: churchMembers.id,
        permanentMemberNo: churchMembers.permanentMemberNo,
        createdAt: churchMembers.createdAt,
      })
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id))
      .orderBy(asc(churchMembers.createdAt));

    const plan = renumberPlan(rows);
    if (!plan.length) {
      return {
        ok: true,
        data: { moved: [] },
        warning: "Every member number on this roll is already its own.",
      };
    }

    // Two steps, so swapping two numbers can never collide halfway through:
    // every moving row is parked on a temporary number, then given its own.
    const now = new Date().toISOString();
    for (const [index, move] of plan.entries()) {
      await db
        .update(churchMembers)
        .set({ permanentMemberNo: `TMP-${church.id}-${index}`, updatedAt: now })
        .where(and(eq(churchMembers.id, move.id), eq(churchMembers.churchId, church.id)));
    }
    for (const move of plan) {
      await db
        .update(churchMembers)
        .set({ permanentMemberNo: move.to, updatedAt: now })
        .where(and(eq(churchMembers.id, move.id), eq(churchMembers.churchId, church.id)));
    }

    // The counter must clear the highest number now on the roll, or the next
    // registration would hand out a number a moved member already prints.
    const highest = nextSequenceFrom(plan.map((move) => move.to)) - 1;
    const [counter] = await db
      .select({ lastIssued: memberNumberCounters.lastIssued })
      .from(memberNumberCounters)
      .where(eq(memberNumberCounters.churchId, church.id))
      .limit(1);
    const onRoll = nextSequenceFrom(rows.map((row) => row.permanentMemberNo)) - 1;
    const lastIssued = Math.max(counter?.lastIssued ?? 0, highest, onRoll);
    if (counter) {
      await db
        .update(memberNumberCounters)
        .set({ lastIssued, updatedAt: now })
        .where(eq(memberNumberCounters.churchId, church.id));
    } else {
      await db.insert(memberNumberCounters).values({ churchId: church.id, lastIssued, updatedAt: now });
    }

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "church_members",
        entityId: church.id,
        churchId: church.id,
        summary: `Renumbered ${plan.length} member${plan.length === 1 ? "" : "s"} after two rolls were joined`,
        before: Object.fromEntries(plan.map((move) => [move.id, move.from])),
        after: Object.fromEntries(plan.map((move) => [move.id, move.to])),
      });
    } catch {
      warning = "Renumbered, but the audit entry could not be written.";
    }

    return {
      ok: true,
      data: { moved: plan.map((move) => ({ from: move.from, to: move.to })) },
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return fail(error, "Could not renumber this roll. Try again.");
  }
}

/**
 * Move a daughter church's roll into its mother church.
 *
 * A mother church owns everything below it, so when two churches become one the
 * daughter's people belong on the mother's roll. The mother keeps every number
 * it already prints; a daughter's member keeps theirs when it is free and takes
 * the next free one when it is not. The member row's id never changes, and the
 * permanent pass hangs on the global identity, so every card in a pocket keeps
 * working straight through the move.
 *
 * Nothing is deleted: the daughter church itself stays, with an empty roll, and
 * the moves are written to the audit log in one entry.
 */
export async function mergeDaughterRoll(
  input: { churchId?: string | null; daughterChurchId: string },
  roleSlug = "church-admin",
): Promise<
  MembershipResult<{
    moved: number;
    kept: number;
    changes: { from: string; to: string }[];
    /** People the mother church already held: recorded once, never twice. */
    folded: number;
    /** Records sharing one address, which only the office may decide about. */
    sameAddress: string[];
  }>
> {
  try {
    if (!canEditMember(roleSlug)) return { ok: false, error: editDeniedMessage };
    const church = await resolveChurch(input.churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const daughter = await resolveChurch(input.daughterChurchId);
    if (!daughter) return { ok: false, error: "That church no longer exists." };
    if (daughter.id === church.id) {
      return { ok: false, error: "A church cannot be merged into itself." };
    }

    // The open church must really be the daughter's mother church. Read from the
    // stored relationship, never from the request.
    const owns = await ownsRecordOf({
      viewerChurchId: church.id,
      recordChurchId: daughter.id,
      viewerName: church.name,
    });
    if (!owns.owns) return { ok: false, error: owns.reason };

    const db = await getDb();

    // A church that is still active keeps its own roll. Its people belong to it,
    // and rewriting their rows puts the mother church's name on every one of their
    // records — and leaves them unable to be sent anywhere, because a transfer is
    // started by the church they stand on. Only a dissolved church hands its roll
    // over; for everyone else, people move through Member transfers, where both
    // churches agree.
    const [daughterState] = await db
      .select({ status: churches.status })
      .from(churches)
      .where(eq(churches.id, daughter.id))
      .limit(1);
    if ((daughterState?.status ?? "active") === "active") {
      return {
        ok: false,
        error: `${daughter.name} is still an active church, so its people stay on its own roll. Move a member with Member transfers instead — both churches agree there.`,
      };
    }

    const columns = {
      id: churchMembers.id,
      permanentMemberNo: churchMembers.permanentMemberNo,
      globalPersonId: churchMembers.globalPersonId,
      email: churchMembers.email,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      status: churchMembers.status,
    };
    const motherRows = await db
      .select(columns)
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id))
      .orderBy(asc(churchMembers.createdAt));
    const daughterRows = await db
      .select(columns)
      .from(churchMembers)
      .where(eq(churchMembers.churchId, daughter.id))
      .orderBy(asc(churchMembers.createdAt));

    if (!daughterRows.length) {
      return {
        ok: true,
        data: { moved: 0, kept: 0, changes: [], folded: 0, sameAddress: [] },
        warning: mergeSummary({
          daughterName: daughter.name,
          motherName: church.name,
          members: 0,
          kept: 0,
          moved: 0,
        }),
      };
    }

    // Who is already here. One human can be registered at both churches, and
    // moving that row would put the same person on the roll twice. The rule lives
    // in record-ownership so it is decided in one place and can be proven.
    const foldedIds = await effectiveIdentitiesOf(
      [...motherRows, ...daughterRows]
        .map((row) => row.globalPersonId)
        .filter((id): id is string => Boolean(id)),
    );
    const { moving, alreadyHere, sameAddress } = mergeRollSplit({
      mother: motherRows,
      daughter: daughterRows,
      folded: foldedIds,
    });

    const plan = mergeNumberPlan({ mother: motherRows, daughter: moving });
    const nextNumberFor = new Map(plan.map((move) => [move.id, move.to]));
    const now = new Date().toISOString();

    // Two steps: every changing row is parked first, so a swap can never collide
    // halfway through the unique index on (church_id, permanent_member_no).
    for (const [index, move] of plan.entries()) {
      await db
        .update(churchMembers)
        .set({ permanentMemberNo: `TMP-MERGE-${index}`, updatedAt: now })
        .where(and(eq(churchMembers.id, move.id), eq(churchMembers.churchId, daughter.id)));
    }

    // Then each row is filed into the mother church with its final number. A row
    // whose number was already free simply carries it across unchanged.
    for (const row of moving) {
      await db
        .update(churchMembers)
        .set({
          churchId: church.id,
          permanentMemberNo: nextNumberFor.get(row.id) ?? row.permanentMemberNo,
          updatedAt: now,
        })
        .where(and(eq(churchMembers.id, row.id), eq(churchMembers.churchId, daughter.id)));
    }

    // The record the mother church already holds stays the one people use; the
    // daughter's copy is kept as an archived row that names where the person now
    // stands, so nothing about their history is rewritten or thrown away.
    for (const { row, motherNo } of alreadyHere) {
      await db
        .update(churchMembers)
        .set({ status: "archived", updatedAt: now })
        .where(and(eq(churchMembers.id, row.id), eq(churchMembers.churchId, daughter.id)));
      await writeAudit({
        action: "update",
        entity: "church_members",
        entityId: row.id,
        churchId: church.id,
        summary: `Folded ${row.firstName} ${row.lastName} into ${church.name}'s roll as ${motherNo}, which already held them.`,
        before: { churchId: daughter.id, memberNo: row.permanentMemberNo, status: row.status ?? null },
        after: { churchId: daughter.id, status: "archived", heldOnMotherRollAs: motherNo },
      });
    }

    // The mother's counter must clear the highest number now on its roll, or the
    // next registration would hand out a number a moved member already prints.
    const onRoll = [
      ...motherRows.map((row) => row.permanentMemberNo),
      ...moving.map((row) => nextNumberFor.get(row.id) ?? row.permanentMemberNo),
    ];
    const highest = nextSequenceFrom(onRoll) - 1;
    const [counter] = await db
      .select({ lastIssued: memberNumberCounters.lastIssued })
      .from(memberNumberCounters)
      .where(eq(memberNumberCounters.churchId, church.id))
      .limit(1);
    const lastIssued = Math.max(counter?.lastIssued ?? 0, highest);
    if (counter) {
      await db
        .update(memberNumberCounters)
        .set({ lastIssued, updatedAt: now })
        .where(eq(memberNumberCounters.churchId, church.id));
    } else {
      await db.insert(memberNumberCounters).values({ churchId: church.id, lastIssued, updatedAt: now });
    }

    const summary = mergeSummary({
      daughterName: daughter.name,
      motherName: church.name,
      members: daughterRows.length,
      kept: moving.length - plan.length,
      moved: plan.length,
      folded: alreadyHere.length,
      sameAddress,
    });

    let warning: string | undefined;
    try {
      await writeAudit({
        action: "update",
        entity: "church_members",
        entityId: daughter.id,
        churchId: church.id,
        summary: `Merged ${daughter.name}'s roll into ${church.name}: ${summary}`,
        before: Object.fromEntries(plan.map((move) => [move.id, move.from])),
        after: Object.fromEntries(
          moving.map((row) => [row.id, nextNumberFor.get(row.id) ?? row.permanentMemberNo]),
        ),
      });
    } catch {
      warning = "The roll was moved, but the audit entry could not be written.";
    }

    return {
      ok: true,
      data: {
        moved: moving.length,
        kept: moving.length - plan.length,
        changes: plan.map((move) => ({ from: move.from, to: move.to })),
        folded: alreadyHere.length,
        sameAddress,
      },
      ...(warning ? { warning } : { warning: summary }),
    };
  } catch (error) {
    return fail(error, "Could not merge that roll. Try again.");
  }
}

/** What one screenful of the directory needs, plus the size of the whole roll. */
export type MemberPage = {
  members: MemberRecord[];
  total: number;
  page: number;
  pageSize: number;
  /** The tiles above the list, counted over the whole roll, not this page. */
  counts: MemberCounts;
  /** Every ministry this church uses, so the filter lists them all. */
  ministries: string[];
  /** How many member numbers are shared by more than one row on this roll. */
  duplicates: number;
  /**
   * Which churches this page actually spans.
   *
   * A centralized organization reads its units as one register, so a screen has
   * to say whose rows are on it — otherwise two people holding the same number in
   * two churches look like a duplicate instead of two members.
   */
  scope: SharedScope;
};

export type MemberCounts = {
  total: number;
  active: number;
  newConverts: number;
  baptized: number;
};

/**
 * One page of the directory, filtered in the database.
 *
 * The list used to read every row on every visit. Now the search text, the
 * ministry and the list being shown are all part of the WHERE clause, so a
 * church with a thousand members reads twenty-five rows and one count — and a
 * search still finds somebody who is not on the page that is open.
 */
export async function listMembersPage(
  churchId: string | null | undefined,
  roleSlug: string,
  options: {
    page?: number | undefined;
    pageSize?: number | undefined;
    query?: string | undefined;
    ministry?: string | null | undefined;
    statuses?: readonly MemberStatus[] | undefined;
    householdId?: string | undefined;
    noHousehold?: boolean | undefined;
    inactiveBefore?: string | undefined;
    baptized?: boolean | undefined;
    /**
     * Read this church's roll alone, ignoring the shared organization scope.
     *
     * One event belongs to one church, so its missing roster must be that
     * church's roll. Letting the shared scope reach it would list a sister
     * church's members as "missing" from a service they were never expected at.
     */
    ownChurchOnly?: boolean | undefined;
  } = {},
): Promise<MembershipResult<MemberPage>> {
  try {
    if (!canReadDirectory(roleSlug)) return { ok: false, error: directoryDeniedMessage };
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const db = await getDb();
    const pageSize = options.pageSize ?? memberPageSize;
    // The churches this page spans. One church unless a stored organization rule
    // says its units are read together; the open church is always first.
    const scope = await readScope(church.id, "membership");
    const scopeIds = options.ownChurchOnly
      ? [church.id]
      : scope.churchIds.length > 0
        ? scope.churchIds
        : [church.id];
    const where: SQL[] = [
      inArray(churchMembers.churchId, scopeIds),
      // A folded copy is not a second person standing on this roll.
      foldedTombstoneExclusion(scopeIds),
    ];

    // Search runs over the whole roll, not the open page: a name typed here
    // finds its person wherever they sit in the count.
    const needle = options.query?.trim().toLowerCase();
    if (needle) {
      const like = `%${needle.replace(/[%_]/g, "")}%`;
      const fields = [
        churchMembers.permanentMemberNo,
        churchMembers.title,
        churchMembers.firstName,
        churchMembers.lastName,
        churchMembers.email,
        churchMembers.phone,
        churchMembers.ministry,
        churchMembers.servingTitle,
      ];
      const anyMatch = or(...fields.map((column) => sql`lower(coalesce(${column}, '')) like ${like}`));
      if (anyMatch) where.push(anyMatch);
    }

    const ministry = normalizeMinistry(options.ministry ?? null);
    if (ministry) where.push(eq(churchMembers.ministry, ministry));
    if (options.statuses?.length) where.push(inArray(churchMembers.status, [...options.statuses]));
    if (options.householdId) where.push(eq(churchMembers.householdId, options.householdId));
    if (options.noHousehold) where.push(isNull(churchMembers.householdId));
    if (options.baptized) where.push(sql`nullif(trim(coalesce(${churchMembers.waterBaptismDate}, '')), '') is not null`);
    if (options.inactiveBefore) {
      // Nobody seen in church since the window opened, or never seen at all.
      where.push(
        sql`not exists (select 1 from event_checkins ec where ec.member_no = ${churchMembers.permanentMemberNo} and ec.church_id = ${churchMembers.churchId} and ec.checked_in_at >= ${options.inactiveBefore})`,
      );
    }

    const condition = where.length === 1 ? where[0] : and(...where);
    const counted = await db
      .select({
        total: sql<number>`count(*)`,
        active: sql<number>`sum(case when ${churchMembers.status} = 'active' then 1 else 0 end)`,
        newConverts: sql<number>`sum(case when ${churchMembers.status} = 'new_convert' then 1 else 0 end)`,
        baptized: sql<number>`sum(case when nullif(trim(coalesce(${churchMembers.waterBaptismDate}, '')), '') is not null then 1 else 0 end)`,
      })
      .from(churchMembers)
      .where(and(inArray(churchMembers.churchId, scopeIds), foldedTombstoneExclusion(scopeIds)));
    const total = Number(counted[0]?.total ?? 0);
    const counts: MemberCounts = {
      total,
      active: Number(counted[0]?.active ?? 0),
      newConverts: Number(counted[0]?.newConverts ?? 0),
      baptized: Number(counted[0]?.baptized ?? 0),
    };

    // The count for the open list decides how many pages there are; it is a
    // second cheap count so the tiles keep describing the whole roll.
    const filtered = await db
      .select({ total: sql<number>`count(*)` })
      .from(churchMembers)
      .where(condition);
    const filteredTotal = Number(filtered[0]?.total ?? 0);

    const page = clampPage(options.page, filteredTotal, pageSize);
    const { limit, offset } = pageWindow(page, pageSize);
    const ministryRows = await db
      .select({ ministry: churchMembers.ministry })
      .from(churchMembers)
      .where(and(inArray(churchMembers.churchId, scopeIds), foldedTombstoneExclusion(scopeIds)));
    // Two rolls joined into one can leave two members printing the same number.
    // Counting them here is what lets the screen say so and offer the fix.
    const duplicated = await db
      .select({ permanentMemberNo: churchMembers.permanentMemberNo })
      .from(churchMembers)
      .where(eq(churchMembers.churchId, church.id))
      .groupBy(churchMembers.permanentMemberNo)
      .having(sql`count(*) > 1`);
    const ministries = [...new Set(ministryRows.map((row) => normalizeMinistry(row.ministry)).filter((name): name is string => Boolean(name)))]
      .sort((a, b) => a.localeCompare(b));
    const rows = await db
      .select()
      .from(churchMembers)
      .where(condition)
      .orderBy(asc(churchMembers.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      ok: true,
      data: {
        members: rows.map(toRecord).map((record) => redactForRole(record, roleSlug)),
        total: filteredTotal,
        page,
        pageSize,
        counts,
        ministries,
        duplicates: duplicated.length,
        scope: options.ownChurchOnly
          ? { ...scope, churchIds: scopeIds, churchNames: [church.name], shared: false, label: "This church only" }
          : scope,
      },
    };
  } catch (error) {
    return fail(error, "Could not load the member directory. Try again.");
  }
}

/**
 * Issue the next permanent number for this church from its own counter.
 *
 * The counter, not the rows on the roll, is the source of truth: an archived
 * member's row is gone but their number stays retired in the counter, so it is
 * never handed to the next person. Reading the counter back after the bump
 * keeps two creates from landing on the same number.
 */
async function issueMemberNo(churchId: string): Promise<string> {
  const db = await getDb();
  const [counter] = await db
    .select({ lastIssued: memberNumberCounters.lastIssued })
    .from(memberNumberCounters)
    .where(eq(memberNumberCounters.churchId, churchId))
    .limit(1);

  // Seed the counter from the highest number this church has ever used — that
  // covers records saved before the counter existed — then count up from there.
  let last = counter?.lastIssued ?? 0;
  if (!counter) {
    const existing = await db
      .select({ permanentMemberNo: churchMembers.permanentMemberNo })
      .from(churchMembers)
      .where(eq(churchMembers.churchId, churchId));
    last = Math.max(0, nextSequenceFrom(existing.map((row) => row.permanentMemberNo)) - 1);
  }

  let candidate = last;
  let issued = "";
  for (let attempt = 0; attempt < 50; attempt += 1) {
    candidate += 1;
    const number = formatPermanentMemberNo(candidate);
    const taken = await db
      .select({ id: churchMembers.id })
      .from(churchMembers)
      .where(and(eq(churchMembers.churchId, churchId), eq(churchMembers.permanentMemberNo, number)))
      .limit(1);
    if (!taken.length) {
      issued = number;
      break;
    }
  }
  if (!issued) throw new Error("Could not allocate a free member number.");

  const now = new Date().toISOString();
  if (counter) {
    await db
      .update(memberNumberCounters)
      .set({ lastIssued: candidate, updatedAt: now })
      .where(eq(memberNumberCounters.churchId, churchId));
  } else {
    await db.insert(memberNumberCounters).values({ churchId, lastIssued: candidate, updatedAt: now });
  }

  return issued;
}

/**
 * The next number this church would receive. Read-only: it reports the same
 * answer `issueMemberNo` will hand out, taking both the counter and the roll
 * into account so an archived number is never offered again.
 */
export async function nextMemberNo(churchId?: string | null): Promise<string | null> {
  const church = await resolveChurch(churchId);
  if (!church) return null;
  const db = await getDb();
  const [counter] = await db
    .select({ lastIssued: memberNumberCounters.lastIssued })
    .from(memberNumberCounters)
    .where(eq(memberNumberCounters.churchId, church.id))
    .limit(1);
  const rows = await db
    .select({ permanentMemberNo: churchMembers.permanentMemberNo })
    .from(churchMembers)
    .where(eq(churchMembers.churchId, church.id));
  const highestOnRoll = nextSequenceFrom(rows.map((row) => row.permanentMemberNo)) - 1;
  return formatPermanentMemberNo(Math.max(counter?.lastIssued ?? 0, highestOnRoll) + 1);
}

async function nextMemberId(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db
    .select({ id: churchMembers.id })
    .from(churchMembers)
    .where(eq(churchMembers.churchId, churchId));
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatMemberId(slug, sequence))) sequence += 1;
  return formatMemberId(slug, sequence);
}

function draftFromInput(input: MemberInput): MemberDraft {
  return {
    title: input.title?.trim() || undefined,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    socialMedia: input.socialMedia?.trim() || undefined,
    homeAddress: input.homeAddress?.trim() || undefined,
    birthday: input.birthday?.trim() || undefined,
    civilStatus: input.civilStatus?.trim() || undefined,
    emergencyContact: input.emergencyContact?.trim() || undefined,
    emergencyPhone: input.emergencyPhone?.trim() || undefined,
    householdName: input.householdName?.trim() || undefined,
    familyRole: input.familyRole?.trim() || undefined,
    familyNotes: input.familyNotes?.trim() || undefined,
    status: input.status,
    firstVisitDate: input.firstVisitDate?.trim() || undefined,
    salvationDate: input.salvationDate?.trim() || undefined,
    waterBaptismDate: input.waterBaptismDate?.trim() || undefined,
    membershipClassDate: input.membershipClassDate?.trim() || undefined,
    ministry: normalizeMinistry(input.ministry),
    servingTitle: input.servingTitle?.trim() || undefined,
    pastoralNotes: input.pastoralNotes?.trim() || undefined,
  };
}

export async function createMember(input: MemberInput): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canEditMember(input.actorRole)) return { ok: false, error: editDeniedMessage };

    const church = await resolveChurch(input.churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };

    const draft = draftFromInput(input);
    const errors = validateMemberDraft(draft);
    const message = firstDraftError(errors);
    if (message) return { ok: false, error: message };

    const db = await getDb();
    const id = await nextMemberId(church.id, church.slug);
    const permanentMemberNo = await issueMemberNo(church.id);

    // The person gets a platform-wide identity of their own at the moment they
    // are registered, and the roll row is linked to it. The church keeps its
    // own number; the identity is what a QR resolves through.
    const globalPersonId = identityIdForMember(id);
    await db.insert(memberIdentities).values({ id: globalPersonId, status: "active" }).onConflictDoNothing();

    await db.insert(churchMembers).values({
      id,
      churchId: church.id,
      permanentMemberNo,
      globalPersonId,
      title: draft.title ?? null,
      firstName: draft.firstName,
      lastName: draft.lastName,
      email: draft.email ?? null,
      phone: draft.phone ?? null,
      socialMedia: draft.socialMedia ?? null,
      homeAddress: draft.homeAddress ?? null,
      birthday: draft.birthday ?? null,
      civilStatus: draft.civilStatus ?? null,
      emergencyContact: draft.emergencyContact ?? null,
      emergencyPhone: draft.emergencyPhone ?? null,
      householdName: draft.householdName ?? null,
      familyRole: draft.familyRole ?? null,
      familyNotes: draft.familyNotes ?? null,
      status: draft.status,
      firstVisitDate: draft.firstVisitDate ?? null,
      salvationDate: draft.salvationDate ?? null,
      waterBaptismDate: draft.waterBaptismDate ?? null,
      membershipClassDate: draft.membershipClassDate ?? null,
      ministry: draft.ministry,
      servingTitle: draft.servingTitle ?? null,
      pastoralNotes: draft.pastoralNotes ?? null,
    });

    const [saved] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!saved) return { ok: false, error: "The member was saved but could not be read back." };
    const record = toRecord(saved);

    // The same address on another roll is usually the same human being. The
    // platform will not join two records on an address alone, so it names the
    // other one and leaves the decision to the office instead of quietly making a
    // twin that later has to be untangled.
    let sameAddressWarning: string | undefined;
    const mail = draft.email?.trim().toLowerCase();
    if (mail) {
      sameAddressWarning = await sharedAddressWarning(db, mail, {
        excludeMemberId: id,
        openChurchId: church.id,
        sameChurch: false,
      });
    }

    // A member who typed a family name is put into that family right away, so
    // the Families tab does not start out empty for a church that filled in its
    // roll. A failure here must not lose the member: it is reported, not hidden.
    let familyWarning: string | undefined;
    try {
      await fileMemberIntoHousehold(id, church.id);
    } catch {
      familyWarning = "Saved, but the family could not be linked yet.";
    }

    const warning = await audit({
      action: "create",
      entityId: id,
      churchId: church.id,
      summary: `Added ${record.firstName} ${record.lastName} (${record.permanentMemberNo})`,
      after: snapshot(record),
    });

    const result: MembershipResult<MemberRecord> = { ok: true, data: redactForRole(record, input.actorRole) };
    const warn = sameAddressWarning ?? warning ?? familyWarning;
    if (warn) result.warning = warn;
    return result;
  } catch (error) {
    return fail(error, "Could not save the member. Try again.");
  }
}

/** Strip changes a role may not make — a notes-only role keeps just the notes. */
async function allowedChanges(changes: MemberChange, roleSlug: string): Promise<MemberChange> {
  const { allowedFields } = await import("./membership-directory");
  const allowed = allowedFields(roleSlug);
  if (allowed === "all") return changes;
  if (allowed === "notes-only") {
    const out: MemberChange = {};
    if (changes.pastoralNotes !== undefined) out.pastoralNotes = changes.pastoralNotes;
    return out;
  }
  return {};
}

export async function updateMember(
  id: string,
  changes: MemberChange,
  roleSlug: string,
  churchId?: string | null,
): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canEditMember(roleSlug) && !canEditNotesOnly(roleSlug)) {
      return { ok: false, error: editDeniedMessage };
    }

    const db = await getDb();
    const [before] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!before) return { ok: false, error: "That member no longer exists." };

    // A member belongs to one church: the edit must name that church, so an id
    // belonging to another tenant cannot be changed through this desk.
    const church = await resolveChurch(churchId ?? before.churchId);
    // The open church must own the record: its own, or one belonging to a
    // daughter church it is mother of. Anything else names a stranger.
    if (church && before.churchId !== church.id) {
      const owns = await ownsRecordOf({
        viewerChurchId: church.id,
        recordChurchId: before.churchId,
        viewerName: church.name,
      });
      if (!owns.owns) return { ok: false, error: owns.reason };
    }

    const permitted = await allowedChanges(changes, roleSlug);
    if (Object.keys(permitted).length === 0) {
      return { ok: false, error: "This role may only update the pastoral care notes." };
    }

    const set: Partial<typeof churchMembers.$inferInsert> = {};
    if (permitted.title !== undefined) set.title = permitted.title.trim() || null;
    if (permitted.firstName !== undefined) set.firstName = permitted.firstName.trim();
    if (permitted.lastName !== undefined) set.lastName = permitted.lastName.trim();
    if (permitted.email !== undefined) set.email = permitted.email.trim() || null;
    if (permitted.phone !== undefined) set.phone = permitted.phone.trim() || null;
    if (permitted.socialMedia !== undefined) set.socialMedia = permitted.socialMedia.trim() || null;
    if (permitted.homeAddress !== undefined) set.homeAddress = permitted.homeAddress.trim() || null;
    if (permitted.birthday !== undefined) set.birthday = permitted.birthday.trim() || null;
    if (permitted.civilStatus !== undefined) set.civilStatus = permitted.civilStatus.trim() || null;
    if (permitted.emergencyContact !== undefined) set.emergencyContact = permitted.emergencyContact.trim() || null;
    if (permitted.emergencyPhone !== undefined) set.emergencyPhone = permitted.emergencyPhone.trim() || null;
    if (permitted.householdName !== undefined) set.householdName = permitted.householdName.trim() || null;
    if (permitted.familyRole !== undefined) set.familyRole = permitted.familyRole.trim() || null;
    if (permitted.familyNotes !== undefined) set.familyNotes = permitted.familyNotes.trim() || null;
    if (permitted.status !== undefined) set.status = permitted.status;
    if (permitted.firstVisitDate !== undefined) set.firstVisitDate = permitted.firstVisitDate.trim() || null;
    if (permitted.salvationDate !== undefined) set.salvationDate = permitted.salvationDate.trim() || null;
    if (permitted.waterBaptismDate !== undefined) set.waterBaptismDate = permitted.waterBaptismDate.trim() || null;
    if (permitted.membershipClassDate !== undefined) set.membershipClassDate = permitted.membershipClassDate.trim() || null;
    if (permitted.ministry !== undefined) set.ministry = normalizeMinistry(permitted.ministry);
    if (permitted.servingTitle !== undefined) set.servingTitle = permitted.servingTitle.trim() || null;
    if (permitted.pastoralNotes !== undefined) set.pastoralNotes = permitted.pastoralNotes.trim() || null;

    // Validate the record as it will read after the change, not just the delta.
    const merged: MemberDraft = {
      ...draftFromRow(before),
      ...permitted,
      ministry: normalizeMinistry(permitted.ministry ?? before.ministry),
    };
    const errors = validateMemberDraft(merged);
    const message = firstDraftError(errors);
    if (message) return { ok: false, error: message };

    set.updatedAt = localDateIso();

    await db.update(churchMembers).set(set).where(eq(churchMembers.id, id));
    const [after] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!after) return { ok: false, error: "The member was saved but could not be read back." };
    const record = toRecord(after);
    const beforeRecord = toRecord(before);

    // Changing the family name on the profile moves the person with it: the new
    // name files them into that family, and only an unlink does not.
    let familyWarning: string | undefined;
    if (permitted.householdName !== undefined || permitted.familyRole !== undefined) {
      if (before.householdId && !permitted.householdName) {
        await db
          .update(churchMembers)
          .set({ householdId: null, householdRole: null })
          .where(eq(churchMembers.id, id));
      } else if (permitted.householdName) {
        try {
          if (before.householdId) {
            await db
              .update(churchMembers)
              .set({ householdId: null, householdRole: null })
              .where(eq(churchMembers.id, id));
          }
          await fileMemberIntoHousehold(id, church?.id ?? before.churchId);
        } catch {
          familyWarning = "Changes saved, but the family could not be updated yet.";
        }
      }
    }

    const warning = await audit({
      action: "update",
      entityId: id,
      churchId: record.churchId,
      summary: `Updated ${record.firstName} ${record.lastName} (${record.permanentMemberNo})`,
      before: snapshot(beforeRecord),
      after: snapshot(record),
    });

    // An address changed on an edit makes a twin exactly as easily as one typed on
    // a new record, so the same warning runs here. It is a warning and never a
    // block: a family legitimately shares one address.
    let sameAddressWarning: string | undefined;
    const mail = record.email?.trim().toLowerCase();
    const addressChanged = permitted.email !== undefined;
    if (mail && addressChanged) {
      sameAddressWarning = await sharedAddressWarning(db, mail, {
        excludeMemberId: id,
        openChurchId: church?.id ?? before.churchId,
        sameChurch: true,
      });
    }

    const result: MembershipResult<MemberRecord> = { ok: true, data: redactForRole(record, roleSlug) };
    const warn = sameAddressWarning ?? warning ?? familyWarning;
    if (warn) result.warning = warn;
    return result;
  } catch (error) {
    return fail(error, "Could not save the changes. Try again.");
  }
}

function draftFromRow(row: MemberRow): MemberDraft {
  const record = toRecord(row);
  return {
    title: record.title,
    firstName: record.firstName,
    lastName: record.lastName,
    email: record.email,
    phone: record.phone,
    socialMedia: record.socialMedia,
    homeAddress: record.homeAddress,
    birthday: record.birthday,
    civilStatus: record.civilStatus,
    emergencyContact: record.emergencyContact,
    emergencyPhone: record.emergencyPhone,
    householdName: record.householdName,
    familyRole: record.familyRole,
    familyNotes: record.familyNotes,
    status: record.status,
    firstVisitDate: record.firstVisitDate,
    salvationDate: record.salvationDate,
    waterBaptismDate: record.waterBaptismDate,
    membershipClassDate: record.membershipClassDate,
    ministry: record.ministry,
    servingTitle: record.servingTitle,
    pastoralNotes: record.pastoralNotes,
  };
}

/**
 * Archiving removes the row but the permanent number is kept out of circulation
 * by the audit entry — a number is never handed to a different person.
 */
export async function archiveMember(
  id: string,
  roleSlug: string,
  churchId?: string | null,
): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  try {
    if (!canArchiveMember(roleSlug)) return { ok: false, error: archiveDeniedMessage };

    const db = await getDb();
    const [before] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!before) return { ok: false, error: "That member no longer exists." };
    const church = await resolveChurch(churchId ?? before.churchId);
    // The open church must own the record: its own, or one belonging to a
    // daughter church it is mother of. Anything else names a stranger.
    if (church && before.churchId !== church.id) {
      const owns = await ownsRecordOf({
        viewerChurchId: church.id,
        recordChurchId: before.churchId,
        viewerName: church.name,
      });
      if (!owns.owns) return { ok: false, error: owns.reason };
    }
    const record = toRecord(before);

    await db.delete(churchMembers).where(eq(churchMembers.id, id));

    const warning = await audit({
      action: "delete",
      entityId: id,
      churchId: record.churchId,
      summary: `Archived ${record.firstName} ${record.lastName} (${record.permanentMemberNo}) — number retired`,
      before: snapshot(record),
    });

    return warning ? { ok: true, warning } : { ok: true };
  } catch (error) {
    return fail(error, "Could not archive the member. Try again.");
  }
}

/**
 * A member record as the caller may see it. Pastoral notes need the
 * `view-confidential` action on top of the role matrix, so a role that merely
 * reads the directory never receives them.
 */
export async function getMember(
  id: string,
  roleSlug = "church-admin",
  churchId?: string | null,
): Promise<MembershipResult<MemberRecord>> {
  try {
    if (!canReadDirectory(roleSlug)) return { ok: false, error: directoryDeniedMessage };
    const db = await getDb();
    const [row] = await db.select().from(churchMembers).where(eq(churchMembers.id, id)).limit(1);
    if (!row) return { ok: false, error: "That member no longer exists." };
    const church = await resolveChurch(churchId ?? row.churchId);
    if (church && row.churchId !== church.id) {
      const owns = await ownsRecordOf({
        viewerChurchId: church.id,
        recordChurchId: row.churchId,
        viewerName: church.name,
      });
      if (!owns.owns) return { ok: false, error: owns.reason };
    }
    const confidential = await authorizeRequest({
      churchId: row.churchId,
      resource: "membership.pastoral-notes",
      action: "view-confidential",
    });
    const record = toRecord(row);
    return { ok: true, data: confidential.allowed ? record : redactForRole(record, roleSlug) };
  } catch (error) {
    return fail(error, "Could not load the member. Try again.");
  }
}

/**
 * A download of the directory needs the `export` action, so contact details
 * cannot be lifted by anyone who can merely open the member list.
 */
export async function exportMembers(
  churchId?: string | null,
  roleSlug = "church-admin",
): Promise<MembershipResult<MemberRecord[]>> {
  const church = await resolveChurch(churchId);
  if (!church) return { ok: false, error: "Create a church in the platform portal first." };
  const guard = await authorizeRequest({ churchId: church.id, resource: "membership", action: "export" });
  if (!guard.allowed) return { ok: false, error: guard.error };
  const listed = await listMembers(church.id, roleSlug);
  if (!listed.ok) return listed;
  // A download of the whole roll is a movement of personal data, so it is noted
  // and the church's administrators are told. The export still succeeds.
  await noteDirectoryExport({
    churchId: church.id,
    churchName: church.name,
    churchSlug: church.slug,
    count: listed.data.length,
    actorEmail: (await requestIdentity()).session?.person.email ?? "the developer console",
    actorRole: roleSlug,
  }).catch(() => undefined);
  return { ok: true, data: listed.data };
}

/** Which church the portal is working on, for the header line. */
export async function currentChurchName(churchId?: string | null): Promise<string | null> {
  const church = await resolveChurch(churchId);
  return church?.name ?? null;
}

/** A member's most recent check-in timestamp, keyed by permanent member number. */
export type AttendanceRecency = Record<string, string>;

export async function memberAttendanceRecency(
  churchId?: string | null,
): Promise<MembershipResult<AttendanceRecency>> {
  try {
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };
    const db = await getDb();
    const rows = await db
      .select({ memberNo: eventCheckins.memberNo, checkedInAt: eventCheckins.checkedInAt })
      .from(eventCheckins)
      .where(eq(eventCheckins.churchId, church.id));
    // One row per member: the newest check-in wins.
    const latest: AttendanceRecency = {};
    for (const row of rows) {
      const key = row.memberNo.toUpperCase();
      const current = latest[key];
      if (!current || row.checkedInAt > current) latest[key] = row.checkedInAt;
    }
    return { ok: true, data: latest };
  } catch (error) {
    return fail(error, "Could not read the attendance history. Try again.");
  }
}

/**
 * One member's own attendance, so a pastor can see how active they really are.
 *
 * The roll holds a last-seen date; this answers the next question the profile
 * was asked and could not answer: is this person in church every week, now and
 * then, or slipping away? The counts come from the check-in rows on the same
 * roll the person stands on, so a sister church's identical number can never
 * inflate it.
 */
export type MemberAttendanceHistory = {
  memberNo: string;
  memberName: string;
  /** The most recent visits, newest first - the list under the strip. */
  visits: AttendanceVisit[];
  summary: AttendanceSummary;
};

export async function memberAttendanceHistory(
  memberId: string,
  churchId?: string | null,
): Promise<MembershipResult<MemberAttendanceHistory>> {
  try {
    const church = await resolveChurch(churchId);
    if (!church) return { ok: false, error: "Create a church in the platform portal first." };
    const db = await getDb();
    const [member] = await db.select().from(churchMembers).where(eq(churchMembers.id, memberId)).limit(1);
    if (!member) return { ok: false, error: "That member could not be found." };

    // A record opened from a shared roll may live on a sister church's roll. It
    // is readable only through the same rule that let the roll show it, so this
    // read cannot become a side door into another church's people.
    const scope = await readScope(church.id, "membership");
    if (member.churchId !== church.id && !scope.churchIds.includes(member.churchId)) {
      return { ok: false, error: otherChurchMessage };
    }

    // Rows written before the roll was stored on a check-in have no roll, so the
    // event's own church answers for those instead of dropping them.
    const rows = await db
      .select({ at: eventCheckins.checkedInAt, method: eventCheckins.method, eventTitle: churchEvents.title })
      .from(eventCheckins)
      .leftJoin(churchEvents, eq(churchEvents.id, eventCheckins.eventId))
      .where(
        and(
          eq(eventCheckins.memberNo, member.permanentMemberNo),
          or(
            eq(eventCheckins.memberChurchId, member.churchId),
            and(isNull(eventCheckins.memberChurchId), eq(churchEvents.churchId, member.churchId)),
          ),
        ),
      )
      .orderBy(desc(eventCheckins.checkedInAt))
      .limit(60);

    const visits: AttendanceVisit[] = rows.map((row) => ({
      at: row.at,
      eventTitle: row.eventTitle ?? undefined,
      method: row.method,
    }));
    const summary = summarizeAttendance(visits, localDateIso(), attendanceWindowWeeks, member.createdAt ?? null);

    return {
      ok: true,
      data: {
        memberNo: member.permanentMemberNo,
        memberName: [member.firstName, member.lastName].filter(Boolean).join(" "),
        visits: visits.slice(0, 8),
        summary,
      },
    };
  } catch (error) {
    return fail(error, "Could not read this member's attendance. Try again.");
  }
}

/** Look a member up by their scanned permanent number (check-in desks use it). */
export async function findMemberByNo(
  memberNo: string,
  churchId?: string | null,
): Promise<MemberRecord | undefined> {
  const church = await resolveChurch(churchId);
  if (!church) return undefined;
  const db = await getDb();
  // A shared register can hold two churches' "CCOS-2026-00001", and they are
  // different people. The signed-in church's own roll answers first, so a
  // number that exists here is never borrowed from a sister church; only after
  // that does the organization's rule get a say. Without the second half, a
  // daughter-church member was found by her permanent pass but reached the desk
  // with no name, no ministry, and her number printed in place of them.
  // Same subject as the roll this desk shows, so the two can never disagree.
  const scope = await readScope(church.id, "membership");
  const churchIds = scope.churchIds.length > 0 ? scope.churchIds : [church.id];
  const rows = dropFoldedTombstones(
    await db
      .select()
      .from(churchMembers)
      .where(
        and(
          inArray(churchMembers.churchId, churchIds),
          eq(churchMembers.permanentMemberNo, memberNo.toUpperCase()),
        ),
      ),
  );
  const row = rows.find((entry) => entry.churchId === church.id) ?? rows[0];
  if (!row) return undefined;

  // How active this person is, asked in the same breath as finding them: the
  // desk is about to confirm them, and an usher should see a regular from a
  // first-timer without a second screen. Their own roll and their own number,
  // so a sister church's identical number can never inflate it.
  const [history] = await db
    .select({
      total: sql<number>`count(*)`,
      lastAt: sql<string | null>`max(${eventCheckins.checkedInAt})`,
    })
    .from(eventCheckins)
    .where(
      and(
        eq(eventCheckins.memberNo, row.permanentMemberNo),
        eq(eventCheckins.memberChurchId, row.churchId),
      ),
    );

  return {
    ...toRecord(row),
    attendanceCount: Number(history?.total ?? 0),
    ...(history?.lastAt ? { lastPresentAt: history.lastAt } : {}),
  };
}

/**
 * Type-ahead search for the check-in desk, inside ONE church.
 *
 * The desk used to search a hardcoded demo roll, so every church saw the same
 * names. The search now reads this church's own saved records and nothing else:
 * a real church with no members saved yet is genuinely empty, never another
 * church's roll or the sample names. Only the bundled demo church borrows the
 * bundled sample data, and that never leaves the browser.
 */
export async function searchMembers(
  query: string,
  churchId?: string | null,
  limit = 6,
): Promise<{ source: "saved" | "empty"; members: MemberRecord[] }> {
  const church = await resolveChurch(churchId);
  if (!church) return { source: "empty", members: [] };
  const needle = query.trim().toLowerCase();
  if (!needle) return { source: "empty", members: [] };

  const db = await getDb();
  // The same span as the roll the desk shows. A shared register means a usher
  // may look up a sister church's member by name as well as scan her pass; if
  // the search stayed on one church, half the roll would be unsearchable.
  const scope = await readScope(church.id, "membership");
  const churchIds = scope.churchIds.length > 0 ? scope.churchIds : [church.id];
  const rows = dropFoldedTombstones(
    await db.select().from(churchMembers).where(inArray(churchMembers.churchId, churchIds)),
  );
  // "empty" means the whole visible roll has nothing saved yet. That answer is
  // final: no caller may fill it in with anyone else's names.
  if (!rows.length) return { source: "empty", members: [] };

  const members = rows
    .map(toRecord)
    .filter((record) =>
      `${record.permanentMemberNo} ${record.title ?? ""} ${record.firstName} ${record.lastName} ${record.ministry ?? ""} ${record.servingTitle ?? ""} ${record.phone ?? ""} ${record.email ?? ""}`
        .toLowerCase()
        .includes(needle),
    )
    .slice(0, limit);
  return { source: "saved", members };
}
