// Server-only read of the Global Registry. Never import this from a route or a
// component: the rules it applies live in `global-registry-directory.ts`.
//
// One read answers the whole sheet, because the old pair of screens each read
// half of it: who a person is, every church holding them, whether the card in
// their hand still works, and which numbers two churches happen to share.
import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { getDb } from "@/lib/db.server";
import {
  churchMembers,
  churches,
  memberAffiliations,
  memberIdentities,
  memberQrTokens,
} from "@/lib/schema";
import {
  displayNameOf,
  passStateOf,
} from "./identity-directory";
import { effectiveIdentitiesOf } from "./member-identity.server";
import {
  filterGlobalPeople,
  globalFilterFrom,
  sharedNumbersOf,
  type GlobalPersonRow,
  type GlobalTie,
} from "./global-registry-directory";

/**
 * Every person the platform knows, with the churches that hold them and the
 * state of their card.
 *
 * A handful of grouped reads rather than one per person: the sheet lists up to
 * sixty people, and sixty round trips is not a page load.
 */
export async function readGlobalRegistry(
  options: { query?: string; filter?: string } = {},
): Promise<GlobalPersonRow[]> {
  const db = await getDb();

  // The roll rows: one per church a person is registered at.
  const rolls = await db
    .select({
      memberId: churchMembers.id,
      identityId: churchMembers.globalPersonId,
      memberNo: churchMembers.permanentMemberNo,
      title: churchMembers.title,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      churchId: churchMembers.churchId,
      churchName: churches.name,
      memberStatus: churchMembers.status,
    })
    .from(churchMembers)
    .innerJoin(churches, eq(churches.id, churchMembers.churchId))
    .orderBy(desc(churchMembers.createdAt));

  // A roll row that never got an identity is not lost: one is created for it on
  // first read, the same derivation a member created through the portal uses.
  const identityIds = rolls
    .map((roll) => roll.identityId)
    .filter((id): id is string => Boolean(id));
  if (identityIds.length === 0) return [];

  // When two records turn out to be one human, the losing identity points at the
  // survivor. Folding here is what stops the same person being listed twice, once
  // per church, as if they were two members.
  const folded = await effectiveIdentitiesOf(identityIds);
  const survivorIds = [...new Set(identityIds.map((id) => folded.get(id) ?? id))];

  const identityRows = await db
    .select({
      id: memberIdentities.id,
      status: memberIdentities.status,
      mergedIntoId: memberIdentities.mergedIntoId,
    })
    .from(memberIdentities)
    .where(inArray(memberIdentities.id, survivorIds));

  const tokens = await db
    .select({
      id: memberQrTokens.id,
      identityId: memberQrTokens.identityId,
      status: memberQrTokens.status,
    })
    .from(memberQrTokens);

  // Second ties: churches a person also belongs to, without a second record.
  const memberIds = rolls.map((roll) => roll.memberId);
  const ties = await db
    .select({
      memberId: memberAffiliations.memberId,
      churchId: memberAffiliations.churchId,
      churchName: churches.name,
      status: memberAffiliations.status,
    })
    .from(memberAffiliations)
    .innerJoin(churches, eq(churches.id, memberAffiliations.churchId))
    .where(
      and(
        inArray(memberAffiliations.memberId, memberIds),
        eq(memberAffiliations.status, "active"),
      ),
    )
    .orderBy(asc(churches.name));

  const identityOf = new Map<string, { status: string; mergedIntoId: string | null }>();
  for (const row of identityRows) {
    identityOf.set(row.id, { status: row.status, mergedIntoId: row.mergedIntoId ?? null });
  }

  const liveTokensBy = new Map<string, string[]>();
  for (const token of tokens) {
    if (token.status !== "active") continue;
    const holder = folded.get(token.identityId) ?? token.identityId;
    const held = liveTokensBy.get(holder) ?? [];
    held.push(token.id);
    liveTokensBy.set(holder, held);
  }

  // One person, however many churches hold a membership for them.
  const people = new Map<
    string,
    {
      displayName: string;
      rolls: typeof rolls;
      affiliated: { churchName: string }[];
    }
  >();

  for (const roll of rolls) {
    const identityId = folded.get(roll.identityId!) ?? roll.identityId!;
    const entry = people.get(identityId) ?? {
      displayName: "",
      rolls: [] as typeof rolls,
      affiliated: [] as { churchName: string }[],
    };
    entry.rolls.push(roll);
    if (!entry.displayName) entry.displayName = displayNameOf(roll);
    people.set(identityId, entry);
  }

  for (const tie of ties) {
    const holder = rolls.find((roll) => roll.memberId === tie.memberId);
    if (!holder?.identityId) continue;
    const entry = people.get(holder.identityId);
    if (!entry) continue;
    entry.affiliated.push({ churchName: tie.churchName });
  }

  const rows: GlobalPersonRow[] = [];
  for (const [identityId, entry] of people) {
    const identity = identityOf.get(identityId);
    // An identity erased from the platform is not a person the office may act on.
    if (!identity || identity.status === "erased") continue;

    const churchesHeld: GlobalTie[] = entry.rolls.map((roll) => ({
      churchId: roll.churchId,
      name: roll.churchName,
      memberNo: roll.memberNo,
      tie: "own" as const,
    }));
    // A second tie carries no number of its own: the number belongs to a church.
    for (const tie of entry.affiliated) {
      churchesHeld.push({ churchId: "", name: tie.churchName, memberNo: "", tie: "affiliated" });
    }

    const liveTokenIds = liveTokensBy.get(identityId) ?? [];
    const state = passStateOf({
      status: identity.status,
      mergedIntoId: identity.mergedIntoId,
      liveTokens: liveTokenIds.length,
    });

    rows.push({
      identityId,
      displayName: entry.displayName || entry.rolls[0]!.memberNo,
      memberId: entry.rolls[0]!.memberId,
      churchId: entry.rolls[0]!.churchId,
      churches: churchesHeld,
      numbers: entry.rolls.map((roll) => roll.memberNo),
      status: state.label,
      livePass: state.tone === "active",
      liveTokenIds,
      linkedTo: identity.mergedIntoId,
      sharedNumber: false,
    });
  }

  // The number two churches share, marked on both people it belongs to.
  const shared = sharedNumbersOf(rows);
  for (const row of rows) {
    row.sharedNumber = row.numbers.some((number) =>
      shared.has(number.trim().toUpperCase()),
    );
  }

  return filterGlobalPeople(rows, options.query ?? "", globalFilterFrom(options.filter));
}

/** Every number more than one identity holds, for the tidy-up panel. */
export async function reportSharedNumbers(): Promise<{ number: string; people: number }[]> {
  const rows = await readGlobalRegistry({});
  const shared = sharedNumbersOf(rows);
  return [...shared]
    .sort((a, b) => a.localeCompare(b))
    .map((number) => ({
      number,
      people: rows.filter((row) =>
        row.numbers.some((held) => held.trim().toUpperCase() === number),
      ).length,
    }));
}
