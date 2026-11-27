// Server-only read of the identity registry. Never import this from a route or a
// component: the rules it applies live in `identity-directory.ts`.
import { and, desc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db.server";
import {
  churchMembers,
  churches,
  identityLinkRequests,
  memberIdentities,
  memberQrTokens,
} from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import { adoptLinkedRecords } from "./member-identity.server";
import {
  displayNameOf,
  filterFrom,
  identityPageSize,
  linkVerdict,
  matchesIdentityQuery,
  passStateOf,
  passesFilter,
  type IdentityRow,
} from "./identity-directory";

/** URL-safe random text, used only for the id of a link record. */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * The people behind the registry, newest first, with the church that holds them.
 *
 * One grouped read rather than a query per person: an office scrolling a list of
 * forty must not cause forty round trips. A person is listed once even when
 * several churches hold a membership for them — the row names the first church
 * that answers, and the detail read proves every church they belong to.
 */
export async function listIdentities(
  options: { query?: string; filter?: string } = {},
): Promise<IdentityRow[]> {
  const db = await getDb();
  const needle = (options.query ?? "").trim();
  const filter = filterFrom(options.filter);

  const rows = await db
    .select({
      identityId: memberIdentities.id,
      status: memberIdentities.status,
      mergedIntoId: memberIdentities.mergedIntoId,
      memberNo: churchMembers.permanentMemberNo,
      title: churchMembers.title,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      churchName: churches.name,
      churchSlug: churches.slug,
    })
    .from(memberIdentities)
    .innerJoin(churchMembers, eq(churchMembers.globalPersonId, memberIdentities.id))
    .innerJoin(churches, eq(churches.id, churchMembers.churchId))
    .orderBy(desc(memberIdentities.createdAt));

  const tokens = await db
    .select({ identityId: memberQrTokens.identityId, status: memberQrTokens.status })
    .from(memberQrTokens);
  const livePerIdentity = new Map<string, number>();
  for (const token of tokens) {
    if (token.status !== "active") continue;
    livePerIdentity.set(token.identityId, (livePerIdentity.get(token.identityId) ?? 0) + 1);
  }

  const seen = new Map<string, IdentityRow>();
  for (const row of rows) {
    if (seen.has(row.identityId)) continue;
    const state = passStateOf({
      status: row.status,
      mergedIntoId: row.mergedIntoId,
      liveTokens: livePerIdentity.get(row.identityId) ?? 0,
    });
    seen.set(row.identityId, {
      identityId: row.identityId,
      displayName: displayNameOf(row) || row.memberNo,
      memberNo: row.memberNo,
      churchName: row.churchName,
      churchSlug: row.churchSlug,
      status: state.label,
      livePass: state.tone === "active",
    });
  }

  return [...seen.values()]
    .filter((row) => matchesIdentityQuery(row, needle))
    .filter((row) => passesFilter(row, filter))
    .slice(0, identityPageSize);
}

/**
 * Join two identities that are really one person.
 *
 * Nothing is deleted and no membership moves: the losing identity keeps its row
 * and points at the survivor, so a card printed last year, a scan log and a
 * past export all still resolve. It can be undone, because a link decided
 * wrongly would otherwise be permanent.
 */
export async function linkIdentities(input: {
  sourceId: string;
  targetId: string;
  reason: string;
  actor: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const db = await getDb();
  const source = await identityDetail(input.sourceId);
  const target = await identityDetail(input.targetId);
  if (!source) return { ok: false, reason: "That person is not on file." };
  if (!target) return { ok: false, reason: "The person to join them to is not on file." };

  const [existing] = await db
    .select({ mergedIntoId: memberIdentities.mergedIntoId })
    .from(memberIdentities)
    .where(eq(memberIdentities.id, source.identityId))
    .limit(1);

  const verdict = linkVerdict({
    sourceId: source.identityId,
    targetId: target.identityId,
    sourceChurches: source.churches.map((church) => church.name),
    targetChurches: target.churches.map((church) => church.name),
    sourceAlreadyLinked: Boolean(existing?.mergedIntoId),
  });
  if (!verdict.ok) return verdict;

  // The survivor must not itself be a loser, or a link would point at a dead end.
  const [targetRow] = await db
    .select({ mergedIntoId: memberIdentities.mergedIntoId })
    .from(memberIdentities)
    .where(eq(memberIdentities.id, target.identityId))
    .limit(1);
  if (targetRow?.mergedIntoId) {
    return {
      ok: false,
      reason: "That identity was already joined to another. Join to the surviving person instead.",
    };
  }

  const decidedAt = new Date().toISOString();
  await db
    .update(memberIdentities)
    .set({ status: "merged", mergedIntoId: target.identityId })
    .where(eq(memberIdentities.id, source.identityId));

  await db.insert(identityLinkRequests).values({
    id: `lnk_${randomToken().slice(0, 24)}`,
    sourceIdentityId: source.identityId,
    targetIdentityId: target.identityId,
    status: "approved",
    reason: input.reason.trim() || null,
    linkedBy: input.actor,
    decidedAt,
  });

  // The identity alone is not the person: the roll rows and the printed passes
  // point at it. Carrying them across is what makes the join real, otherwise the
  // retired identity keeps answering scans that should now reach the survivor.
  const adopted = await adoptLinkedRecords(source.identityId, target.identityId);

  await writeAudit({
    action: "update",
    entity: "member_identities",
    entityId: source.identityId,
    summary: `Joined identity ${source.identityId} into ${target.identityId}`,
    before: { identity: source.identityId, status: source.status },
    after: {
      identity: source.identityId,
      mergedInto: target.identityId,
      reason: input.reason,
      rolledRowsMoved: String(adopted.rolls),
      passesCarried: String(adopted.passes),
    },
  });

  return { ok: true };
}

/** Undo a link, so a decision made in good faith is not permanent. */
export async function undoIdentityLink(
  sourceId: string,
  actor: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const db = await getDb();
  const [row] = await db
    .select({ mergedIntoId: memberIdentities.mergedIntoId })
    .from(memberIdentities)
    .where(eq(memberIdentities.id, sourceId))
    .limit(1);
  if (!row) return { ok: false, reason: "That person is not on file." };
  if (!row.mergedIntoId) return { ok: false, reason: "That person is not joined to anyone." };

  await db
    .update(memberIdentities)
    .set({ status: "active", mergedIntoId: null })
    .where(eq(memberIdentities.id, sourceId));

  await db
    .update(identityLinkRequests)
    .set({ status: "undone" })
    .where(
      and(
        eq(identityLinkRequests.sourceIdentityId, sourceId),
        eq(identityLinkRequests.status, "approved"),
      ),
    );

  await writeAudit({
    action: "update",
    entity: "member_identities",
    entityId: sourceId,
    summary: `Undid the link joining ${sourceId} to ${row.mergedIntoId}`,
    before: { mergedInto: row.mergedIntoId },
    after: { joined: null },
  });

  return { ok: true };
}

/** One identity, and every church that still holds a membership for it. */
export async function identityDetail(
  identityId: string,
): Promise<
  { identityId: string; status: string; churches: { name: string; memberNo: string }[] } | undefined
> {
  const db = await getDb();
  const [identity] = await db
    .select({ id: memberIdentities.id, status: memberIdentities.status })
    .from(memberIdentities)
    .where(eq(memberIdentities.id, identityId))
    .limit(1);
  if (!identity) return undefined;

  const rows = await db
    .select({ name: churches.name, memberNo: churchMembers.permanentMemberNo })
    .from(churchMembers)
    .innerJoin(churches, eq(churches.id, churchMembers.churchId))
    .where(and(eq(churchMembers.globalPersonId, identity.id), eq(churchMembers.status, "active")));

  return { identityId: identity.id, status: identity.status, churches: rows };
}
