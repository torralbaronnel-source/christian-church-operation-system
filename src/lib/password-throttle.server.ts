// Rate limit for password changes: five wrong attempts per quarter hour.
//
// A password screen that guesses without a limit is an offline-speed attack
// dressed up as a form: the current password is checked against WorkOS, and
// WorkOS has no idea this session has already guessed forty times. The counter
// lives in the same table the sign-in throttle uses, keyed by a digest so the
// address never sits in the clear.

import { eq, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchAuthThrottle } from "./schema";

export const PASSWORD_ATTEMPT_WINDOW_SECONDS = 900;
export const PASSWORD_ATTEMPT_LIMIT = 5;

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * A counter for any other credential flow, keyed the same digest-safe way.
 *
 * The reset screens reuse this table rather than growing a second one: one place
 * that knows how to add an attempt, and one place a tenant purge already clears.
 */
export async function attemptKeys(namespace: string, values: string[]): Promise<string[]> {
  return Promise.all(values.map((value) => digest(`${namespace}|${value || "local"}`)));
}

export async function attemptBlocked(
  keys: string[],
  limit: number = PASSWORD_ATTEMPT_LIMIT,
): Promise<boolean> {
  const db = await getDb();
  const now = Math.floor(Date.now() / 1000);
  for (const id of keys) {
    const [row] = await db
      .select({ attempts: churchAuthThrottle.attempts, expiresAt: churchAuthThrottle.expiresAt })
      .from(churchAuthThrottle)
      .where(eq(churchAuthThrottle.id, id));
    if (row && row.attempts >= limit && row.expiresAt > now) return true;
  }
  return false;
}

/**
 * Records one attempt against each key. `churchId` lets a tenant purge find it.
 *
 * `windowSeconds` is the length of the counting window; it defaults to the
 * credential window so every existing caller behaves exactly as before. The
 * request limiter (`src/lib/rate-limit.server.ts`) passes its own, because a
 * card check and a password reset are not the same kind of traffic — and both go
 * through this one statement instead of a second copy of it.
 *
 * Returns the count now held against the key, so a caller can refuse *after* the
 * increment without a second read.
 */
export async function recordAttempt(
  keys: string[],
  churchId: string | null,
  windowSeconds: number = PASSWORD_ATTEMPT_WINDOW_SECONDS,
): Promise<number> {
  const db = await getDb();
  const now = Math.floor(Date.now() / 1000);
  let count = 0;
  for (const id of keys) {
    const [row] = await db
      .insert(churchAuthThrottle)
      .values({ id, churchId, attempts: 1, expiresAt: now + windowSeconds })
      .onConflictDoUpdate({
        target: churchAuthThrottle.id,
        set: {
          // A fresh window starts once the old one has run out.
          attempts: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.attempts} + 1 else 1 end`,
          expiresAt: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.expiresAt} else ${now + windowSeconds} end`,
        },
      })
      .returning({ attempts: churchAuthThrottle.attempts });
    count = Math.max(count, row?.attempts ?? 1);
  }
  return count;
}

export async function clearAttempts(keys: string[]): Promise<void> {
  const db = await getDb();
  for (const id of keys) await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
}

/** One counter per person and one per address, so neither can be dodged alone. */
export async function passwordAttemptKeys(personId: string, ip: string): Promise<string[]> {
  return [await digest(`password|${personId}`), await digest(`password-ip|${ip || "local"}`)];
}

export async function passwordAttemptBlocked(keys: string[]): Promise<boolean> {
  const db = await getDb();
  const now = Math.floor(Date.now() / 1000);
  for (const id of keys) {
    const [row] = await db
      .select({ attempts: churchAuthThrottle.attempts, expiresAt: churchAuthThrottle.expiresAt })
      .from(churchAuthThrottle)
      .where(eq(churchAuthThrottle.id, id));
    if (row && row.attempts >= PASSWORD_ATTEMPT_LIMIT && row.expiresAt > now) return true;
  }
  return false;
}

export async function recordPasswordFailure(keys: string[]): Promise<void> {
  const db = await getDb();
  const now = Math.floor(Date.now() / 1000);
  for (const id of keys) {
    await db
      .insert(churchAuthThrottle)
      .values({ id, churchId: null, attempts: 1, expiresAt: now + PASSWORD_ATTEMPT_WINDOW_SECONDS })
      .onConflictDoUpdate({
        target: churchAuthThrottle.id,
        set: {
          // A fresh window starts once the old one has run out.
          attempts: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.attempts} + 1 else 1 end`,
          expiresAt: sql`case when ${churchAuthThrottle.expiresAt} > ${now} then ${churchAuthThrottle.expiresAt} else ${now + PASSWORD_ATTEMPT_WINDOW_SECONDS} end`,
        },
      });
  }
}

/** A correct password clears the slate, so a typo today is not held against anyone. */
export async function clearPasswordFailures(keys: string[]): Promise<void> {
  const db = await getDb();
  for (const id of keys) await db.delete(churchAuthThrottle).where(eq(churchAuthThrottle.id, id));
}
