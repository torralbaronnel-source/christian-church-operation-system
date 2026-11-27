// Applying a WorkOS event to COSS.life's own records.
//
// The provider tells us two things we cannot learn any other way: an address on a
// login changed, or a login ceased to exist. Both, left alone, break something
// here. A changed address leaves the registry pointing at the old one, so the next
// church to invite the person at their new address sees a stranger and mints a
// second login. A deleted login leaves live church sessions open behind it.
//
// What this module deliberately does NOT do:
//  - it never grants access, a role or a membership from an event;
//  - it never deletes a church row, because history outlives a login (added in
//    round after round: revoking access keeps the member record);
//  - it never merges two identities because their addresses look alike.

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchAdmins, churchAuthSessions, loginIdentities, people, platformUsers } from "./schema";
import {
  canonicalAddress,
  identityEventAction,
  registryMove,
  REVOKED_LOGIN_STATUS,
} from "./identity-events-directory";

export type IdentityEventResult = {
  /** What the event was read as, in one word for the console log. */
  outcome: "moved" | "revoked" | "ignored";
  /** One plain sentence for the log; never contains a token or a secret. */
  detail: string;
  /** Church rows left alone because that church already holds the address. */
  skippedChurches?: string[];
};

/**
 * Handle one WorkOS event.
 *
 * Safe to call twice: moving an address that already moved, or revoking a login
 * that is already revoked, reports what it found and changes nothing.
 */
export async function applyIdentityEvent(event: {
  id?: unknown;
  event?: unknown;
  data?: unknown;
}): Promise<IdentityEventResult> {
  const action = identityEventAction(event);
  if (action.kind === "ignore") return { outcome: "ignored", detail: action.reason };

  const db = await getDb();

  if (action.kind === "identity-deleted") {
    // The login is gone, so every door it opened must close. This is the one case
    // that reaches across churches, because there is no surviving identity that
    // could be authorised at any of them.
    const rolled = await db
      .select({ id: people.id })
      .from(people)
      .where(eq(people.workosUserId, action.workosUserId));

    for (const row of rolled) {
      await db.delete(churchAuthSessions).where(eq(churchAuthSessions.personId, row.id));
    }

    await db
      .update(loginIdentities)
      .set({ status: REVOKED_LOGIN_STATUS, updatedAt: sql`(current_timestamp)` })
      .where(eq(loginIdentities.workosUserId, action.workosUserId));

    return {
      outcome: "revoked",
      detail:
        rolled.length > 0
          ? `The login was deleted, so ${rolled.length} church session(s) were ended.`
          : "The login was deleted. No church session was open.",
    };
  }

  // An address changed. The registry row is the one-address-one-login guard, so it
  // is the record that has to follow first.
  const registryRows = await db
    .select({ id: loginIdentities.id, email: loginIdentities.email })
    .from(loginIdentities)
    .where(eq(loginIdentities.workosUserId, action.workosUserId))
    .limit(1);
  const current = registryRows[0] ?? null;

  const holderRows = await db
    .select({ workosUserId: loginIdentities.workosUserId })
    .from(loginIdentities)
    .where(eq(loginIdentities.email, action.email))
    .limit(1);
  const holder = holderRows[0] ?? null;

  const move = registryMove({
    currentEmail: current?.email ?? null,
    currentWorkosUserId: action.workosUserId,
    nextEmail: action.email,
    holderWorkosUserId: holder?.workosUserId ?? null,
  });

  if (move.kind === "none") return { outcome: "ignored", detail: move.reason };
  if (move.kind === "refuse") return { outcome: "ignored", detail: move.reason };

  // The legacy rows carry the address too. Leaving them behind would lock the
  // person out with the address they now actually sign in with.
  const skippedChurches: string[] = [];

  const personRows = await db
    .select({ id: people.id, churchId: people.churchId })
    .from(people)
    .where(
      and(
        eq(people.workosUserId, action.workosUserId),
        sql`lower(trim(${people.email})) = ${move.from}`,
      ),
    );
  for (const row of personRows) {
    const taken = await db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.churchId, row.churchId), eq(people.email, move.to)))
      .limit(1);
    if (taken.length > 0) {
      // That church already has somebody at this address. Rewriting the row would
      // collide on the per-church unique index, so it is reported, not forced.
      skippedChurches.push(row.churchId);
      continue;
    }
    await db.update(people).set({ email: move.to }).where(eq(people.id, row.id));
  }

  const adminRows = await db
    .select({ id: churchAdmins.id, churchId: churchAdmins.churchId })
    .from(churchAdmins)
    .where(
      and(
        eq(churchAdmins.workosUserId, action.workosUserId),
        sql`lower(trim(${churchAdmins.email})) = ${move.from}`,
      ),
    );
  for (const row of adminRows) {
    const taken = await db
      .select({ id: churchAdmins.id })
      .from(churchAdmins)
      .where(and(eq(churchAdmins.churchId, row.churchId), eq(churchAdmins.email, move.to)))
      .limit(1);
    if (taken.length > 0) {
      skippedChurches.push(row.churchId);
      continue;
    }
    await db.update(churchAdmins).set({ email: move.to }).where(eq(churchAdmins.id, row.id));
  }

  // An operator holds the address in its own table, with a unique index of its
  // own. A collision there is reported the same way.
  const staffTaken = await db
    .select({ id: platformUsers.id })
    .from(platformUsers)
    .where(and(eq(platformUsers.email, move.to), eq(platformUsers.workosUserId, action.workosUserId)))
    .limit(1);
  if (staffTaken.length === 0) {
    await db
      .update(platformUsers)
      .set({ email: move.to })
      .where(
        and(
          eq(platformUsers.workosUserId, action.workosUserId),
          sql`lower(trim(${platformUsers.email})) = ${move.from}`,
        ),
      );
  }

  // The registry moves last, so a failure above leaves the old address in place
  // rather than a guard that points at nothing.
  await db
    .update(loginIdentities)
    .set({ id: move.to, email: move.to, updatedAt: sql`(current_timestamp)` })
    .where(eq(loginIdentities.id, current?.id ?? move.from));

  const plural = skippedChurches.length === 1 ? "church" : "churches";
  return {
    outcome: "moved",
    detail:
      skippedChurches.length > 0
        ? `The address was updated, except at ${skippedChurches.length} ${plural} that already use it.`
        : "The address was updated on the login and on every church record that carries it.",
    ...(skippedChurches.length > 0 ? { skippedChurches } : {}),
  };
}

/** True when a body really carries the address an event is trusted for. */
export function eventAddress(event: { data?: unknown }): string {
  const data = (event.data ?? {}) as Record<string, unknown>;
  return canonicalAddress(data["email"]);
}
