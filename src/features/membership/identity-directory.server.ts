// Server-only read of the identity registry. Never import this from a route or a
// component: the rules it applies live in `identity-directory.ts`.
import { and, desc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db.server";
import { churchMembers, churches, memberIdentities, memberQrTokens } from "@/lib/schema";
import {
  displayNameOf,
  filterFrom,
  identityPageSize,
  matchesIdentityQuery,
  passStateOf,
  passesFilter,
  type IdentityFilter,
  type IdentityRow,
} from "./identity-directory";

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
