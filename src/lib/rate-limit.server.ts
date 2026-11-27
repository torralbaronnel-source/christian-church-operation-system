// Counting the requests that arrive without signing in.
//
// The rules (which routes, how many, how a caller is named) live in
// `./rate-limit-directory`. This file only spends them: one counter per caller
// and route, kept in the same table the sign-in and password screens already use,
// so there is one place that knows how to add an attempt and one place a tenant
// purge already clears.
//
// The address is never stored. The counter's id is a digest of the route and the
// address, which is enough to count one caller's requests and useless for
// reading back who knocked.

import { attemptKeys, recordAttempt } from "./password-throttle.server";
import { rateLimitExceeded, type RateLimitRule } from "./rate-limit-directory";

export type RateLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number }
  | { allowed: false; unavailable: true };

/**
 * Spends one request from this caller's allowance.
 *
 * The count happens *before* the route runs, and the request that crosses the
 * limit is the one refused — so a limit of five means five get through and the
 * sixth is told to wait.
 *
 * These routes fail closed: if the counter cannot be written (the database is
 * unreachable, say) the caller is refused, and the reply says the service is
 * briefly unavailable rather than accusing them of making too many requests.
 * Silently allowing on a storage failure would turn one broken table into an
 * open door.
 */
export async function takeRateLimit(
  rule: RateLimitRule,
  client: string,
): Promise<RateLimitDecision> {
  try {
    const keys = await attemptKeys("rate", [`${rule.id}|${client}`]);
    // Public routes belong to no church, so the counter stays unowned and a
    // tenant purge never removes it — the same treatment the sign-in IP counter
    // already gets.
    const count = await recordAttempt(keys, null, rule.windowSeconds);
    if (rateLimitExceeded(count, rule.limit)) {
      return { allowed: false, retryAfterSeconds: rule.windowSeconds };
    }
    return { allowed: true };
  } catch {
    return { allowed: false, unavailable: true };
  }
}
