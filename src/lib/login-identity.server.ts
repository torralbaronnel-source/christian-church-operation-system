// The login registry, server side: one row per email address, platform-wide.
//
// Every creation flow that can point a church row at a WorkOS identity goes
// through `claimLoginForEmail` first, so no path can mint a second account for an
// address that already signs in. The table itself is the guardrail — the unique
// index on the canonical email means a duplicate is refused by the database even
// if a future flow forgets to ask.

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchAdmins, churches, loginIdentities, people, platformUsers } from "./schema";
import {
  canonicalEmail,
  claimLogin,
  duplicateAddresses,
  looksLikeEmail,
  type AddressHolder,
  type LoginUse,
} from "./login-identity-directory";

/** Every row on the platform that holds a work email address. */
export async function addressHolders(): Promise<AddressHolder[]> {
  const db = await getDb();
  const adminRows = await db
    .select({
      rowId: churchAdmins.id,
      churchId: churchAdmins.churchId,
      email: churchAdmins.email,
      workosUserId: churchAdmins.workosUserId,
    })
    .from(churchAdmins);
  const peopleRows = await db
    .select({
      rowId: people.id,
      churchId: people.churchId,
      email: people.email,
      workosUserId: people.workosUserId,
    })
    .from(people);
  const staffRows = await db
    .select({
      rowId: platformUsers.id,
      email: platformUsers.email,
      workosUserId: platformUsers.workosUserId,
      status: platformUsers.status,
    })
    .from(platformUsers);

  return [
    ...adminRows.map((row) => ({ source: "admin" as const, ...row })),
    ...peopleRows.map((row) => ({ source: "portal" as const, ...row })),
    // A deactivated operator is not a live claim on the address, so it is left out
    // of the duplicate check rather than making a repair job nobody can act on.
    ...staffRows
      .filter((row) => row.status === "active")
      .map((row) => ({
        source: "platform" as const,
        rowId: row.rowId,
        churchId: null,
        email: row.email,
        workosUserId: row.workosUserId,
      })),
  ];
}

/** Everything the live church rows say about one address. */
export async function loginUses(email: string): Promise<LoginUse[]> {
  const canonical = canonicalEmail(email);
  if (!canonical) return [];
  const db = await getDb();

  const fromPeople = await db
    .select({
      churchId: people.churchId,
      churchName: churches.name,
      workosUserId: people.workosUserId,
    })
    .from(people)
    .leftJoin(churches, eq(churches.id, people.churchId))
    .where(sql`lower(trim(${people.email})) = ${canonical}`);

  const fromAdmins = await db
    .select({
      churchId: churchAdmins.churchId,
      churchName: churches.name,
      workosUserId: churchAdmins.workosUserId,
    })
    .from(churchAdmins)
    .leftJoin(churches, eq(churches.id, churchAdmins.churchId))
    .where(sql`lower(trim(${churchAdmins.email})) = ${canonical}`);

  const merged = new Map<string, LoginUse>();
  for (const row of [...fromPeople, ...fromAdmins]) {
    const existing = merged.get(row.churchId);
    const workosUserId = (row.workosUserId ?? "").trim() || null;
    if (existing) {
      if (!existing.workosUserId && workosUserId) existing.workosUserId = workosUserId;
      continue;
    }
    merged.set(row.churchId, {
      churchId: row.churchId,
      churchName: row.churchName ?? row.churchId,
      workosUserId,
    });
  }
  return Array.from(merged.values());
}

/** What the platform already knows about this address, if anything. */
export async function findLoginIdentity(email: string) {
  const canonical = canonicalEmail(email);
  if (!canonical) return null;
  const db = await getDb();
  const rows = await db
    .select()
    .from(loginIdentities)
    .where(eq(loginIdentities.email, canonical))
    .limit(1);
  return rows[0] ?? null;
}

export type LoginClaimResult =
  | { ok: true; verdict: "new" | "link"; workosUserId: string | null; churches: string[] }
  | { ok: false; refusal: string };

/**
 * Ask whether `email` may be used, and record that this address is one login.
 *
 * Called before any row is written. A `link` verdict is the normal, desirable
 * answer for an admin who already runs another church: the identity is adopted,
 * nothing is invited, and the churches are recorded together so the console can
 * show what this login opens.
 */
export async function claimLoginForEmail(
  email: string,
  churchId?: string,
): Promise<LoginClaimResult> {
  const canonical = canonicalEmail(email);
  if (!looksLikeEmail(canonical)) {
    return { ok: false, refusal: "That email address does not look right." };
  }

  const known = await findLoginIdentity(canonical);
  const uses = await loginUses(canonical);
  const claim = claimLogin({
    email: canonical,
    existingWorkosUserId: (known?.workosUserId ?? "").trim() || null,
    uses,
  });

  if (claim.verdict === "refuse") return { ok: false, refusal: claim.reason };

  await rememberLogin({
    email: canonical,
    workosUserId: claim.verdict === "link" ? claim.workosUserId : null,
    churchId: churchId ?? null,
    extraChurch: claim.verdict === "link" && uses.length > 1,
  });

  return {
    ok: true,
    verdict: claim.verdict,
    workosUserId: claim.verdict === "link" ? claim.workosUserId : null,
    churches: claim.verdict === "link" ? claim.churches : [],
  };
}

/**
 * Write (or extend) the registry row for an address.
 *
 * The first church that ever used an address becomes its home church. The row is
 * created with the identity id equal to the canonical address, so the primary key
 * can never disagree with the email column behind the unique index.
 */
export async function rememberLogin(params: {
  email: string;
  workosUserId: string | null;
  churchId: string | null;
  extraChurch?: boolean;
}): Promise<void> {
  const email = canonicalEmail(params.email);
  if (!email) return;
  const db = await getDb();
  const workosUserId = (params.workosUserId ?? "").trim() || null;
  const existing = await findLoginIdentity(email);

  if (!existing) {
    await db
      .insert(loginIdentities)
      .values({
        id: email,
        email,
        workosUserId,
        status: "active",
        firstChurchId: params.churchId,
        lastChurchId: params.churchId,
        linkCount: params.churchId ? 1 : 0,
      })
      .onConflictDoNothing();
    return;
  }

  // A known address never gets a second row: the identity is filled in when the
  // login is finally created, and the church count grows as it is linked again.
  // The registry counts the churches itself — a caller's guess about how many
  // rows exist is no basis for a number the console shows.
  const nextWorkos = workosUserId ?? ((existing.workosUserId ?? "").trim() || null);
  const movedChurch = Boolean(
    params.churchId && existing.lastChurchId && params.churchId !== existing.lastChurchId,
  );
  const nextCount = movedChurch ? existing.linkCount + 1 : Math.max(existing.linkCount, 1);
  await db
    .update(loginIdentities)
    .set({
      workosUserId: nextWorkos,
      lastChurchId: params.churchId ?? existing.lastChurchId,
      linkCount: nextCount,
      updatedAt: sql`(current_timestamp)`,
    })
    .where(eq(loginIdentities.id, existing.id));
}

/**
 * Record that an address now resolves to a real WorkOS user.
 *
 * Called after the identity is created or adopted, so the registry holds the id
 * rather than only the address.
 */
export async function linkLoginIdentity(params: {
  email: string;
  workosUserId: string;
  churchId?: string | null;
}): Promise<void> {
  const email = canonicalEmail(params.email);
  const workosUserId = (params.workosUserId ?? "").trim();
  if (!email || !workosUserId) return;
  await rememberLogin({
    email,
    workosUserId,
    churchId: params.churchId ?? null,
  });
}

/** Every address pointing at more than one WorkOS user: the repair queue. */
export async function duplicateLoginReport(): Promise<
  { email: string; workosUserIds: string[]; churches: string[]; platform: boolean }[]
> {
  return duplicateAddresses(await addressHolders());
}

/**
 * Point every church row for one address at a single identity, and retire the
 * registry row for the id that lost.
 *
 * Additive by design: no row is deleted, no church loses access, and the address
 * keeps working from the surviving login. The user id that is dropped is simply
 * no longer referenced, which is what makes the address resolve to one account
 * again.
 */
export async function repairLoginIdentity(
  email: string,
  keepWorkosUserId: string,
): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const canonical = canonicalEmail(email);
  const keep = (keepWorkosUserId ?? "").trim();
  if (!canonical || !keep) return { ok: false, error: "Pick the login to keep." };
  if (!looksLikeEmail(canonical))
    return { ok: false, error: "That email address does not look right." };

  const db = await getDb();
  const updatedPeople = await db
    .update(people)
    .set({ workosUserId: keep })
    .where(sql`lower(trim(${people.email})) = ${canonical}`);
  const updatedAdmins = await db
    .update(churchAdmins)
    .set({ workosUserId: keep, status: "active" })
    .where(sql`lower(trim(${churchAdmins.email})) = ${canonical}`);
  // A platform operator holds the same address in its own table. Leaving that row
  // behind would keep the duplicate alive in the very report that found it.
  const updatedStaff = await db
    .update(platformUsers)
    .set({ workosUserId: keep })
    .where(sql`lower(trim(${platformUsers.email})) = ${canonical}`);

  await rememberLogin({ email: canonical, workosUserId: keep, churchId: null });

  const changed =
    (updatedPeople.rowsAffected ?? 0) +
    (updatedAdmins.rowsAffected ?? 0) +
    (updatedStaff.rowsAffected ?? 0);
  return { ok: true, changed };
}

/** How many churches one address opens — the number the console shows. */
export async function linkedChurchCount(email: string): Promise<number> {
  return (await loginUses(email)).length;
}

/** True when this address is already an admin of the given church. */
export async function adminAlreadyOnChurch(churchId: string, email: string): Promise<boolean> {
  const canonical = canonicalEmail(email);
  const db = await getDb();
  const rows = await db
    .select({ id: churchAdmins.id })
    .from(churchAdmins)
    .where(
      and(
        eq(churchAdmins.churchId, churchId),
        sql`lower(trim(${churchAdmins.email})) = ${canonical}`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}
