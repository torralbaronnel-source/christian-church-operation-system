// Which requests are counted, how many are allowed, and how a caller is named.
//
// The sign-in form, the password screens and the password-reset screens already
// carry counters of their own (`src/lib/password-throttle.server.ts`). What was
// left open is the other half of the API: the endpoints a stranger may call
// without signing in — a card check, the portal request form, the prayer forms,
// the address lookup the console uses, the inbound mail hook — plus the Hub's
// seat read. Each of those either guesses something (a card code, an address) or
// writes a row, so each is worth a counter.
//
// Rules kept here, in a file with no server imports, so they can be checked
// directly:
//
//   - keyed by address **and** route, never by an email or a name, so one noisy
//     caller cannot use up somebody else's allowance;
//   - a limit is per window, not a lifetime ban: the window rolls over on its own;
//   - the routes that most need a limit fail **closed** — if the counter cannot be
//     read, they refuse rather than quietly letting everything through;
//   - `/api/auth/login` is deliberately absent. It counts *failed attempts*, has
//     its own window and its own sentences, and adding a second counter in front
//     of it would double-count a person's typo.

/** One guarded route. `pattern` may hold `:name` segments, matched exactly. */
export interface RateLimitRule {
  /** Stable id — part of the counter key, so it must never be reused. */
  id: string;
  method: string;
  pattern: string;
  /** Requests allowed inside one window. */
  limit: number;
  windowSeconds: number;
  /** Why this route is counted, in one line, for whoever reads this later. */
  why: string;
}

/**
 * The essential routes, counted per caller address.
 *
 * The numbers are set for a real church, not for a demo: one attendance desk
 * checking cards across a whole service, or a family filling in the prayer form
 * from one shared phone, must not meet a wall. They are generous enough that no
 * ordinary use reaches them, and low enough that guessing a card code or filling
 * a mailbox from one machine stops being practical.
 */
export const rateLimitRules: RateLimitRule[] = [
  {
    id: "public-pass",
    method: "POST",
    pattern: "/api/public/pass",
    limit: 120,
    windowSeconds: 600,
    why: "A card check: a desk scans many in one service, so the allowance is wide.",
  },
  {
    id: "portal-request",
    method: "POST",
    pattern: "/api/public/portal-requests",
    limit: 5,
    windowSeconds: 3600,
    why: "The public application form. Five an hour is more than any honest household needs.",
  },
  {
    id: "prayer-request",
    method: "POST",
    pattern: "/api/public/churches/:slug/prayer-requests",
    limit: 10,
    windowSeconds: 3600,
    why: "A prayer request writes a row and can notify a pastor.",
  },
  {
    id: "prayer-wall",
    method: "POST",
    pattern: "/api/public/churches/:slug/prayer-wall",
    limit: 240,
    windowSeconds: 600,
    why: "Reading the wall. Wide, because a congregation opens it together.",
  },
  {
    id: "prayer-pray",
    method: "POST",
    pattern: "/api/public/churches/:slug/pray",
    limit: 120,
    windowSeconds: 600,
    why: "Tapping \"I prayed\" on many requests in one sitting is ordinary.",
  },
  {
    id: "cookie-consent",
    method: "POST",
    pattern: "/api/public/consent",
    limit: 20,
    windowSeconds: 3600,
    why: "A choice is saved once, and again only when someone changes their mind.",
  },
  {
    id: "login-lookup",
    method: "POST",
    pattern: "/api/platform/logins/check",
    limit: 60,
    windowSeconds: 600,
    why: "Answers whether an address already has a login — the harvesting surface.",
  },
  {
    id: "inbound-email",
    method: "POST",
    pattern: "/api/email/inbound",
    limit: 120,
    windowSeconds: 600,
    why: "A mail hook writes rows on arrival.",
  },
  {
    id: "hub-seats",
    method: "POST",
    pattern: "/api/auth/hub-seats",
    limit: 40,
    windowSeconds: 600,
    why: "Redeems a short-lived sign-in ticket; a person needs one or two.",
  },
];

export const RATE_LIMIT_MESSAGE = "Too many requests. Please wait a moment and try again.";

/**
 * Said when the counter itself cannot be read. These routes fail closed, so the
 * refusal has to name the real reason instead of pretending the caller was noisy.
 */
export const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  "This is briefly unavailable. Please try again in a moment.";

/** Does this path match a rule pattern, `:name` counting as one whole segment? */
export function pathMatchesRule(pattern: string, pathname: string): boolean {
  const wanted = pattern.split("/");
  const given = pathname.split("/");
  if (wanted.length !== given.length) return false;
  for (let index = 0; index < wanted.length; index += 1) {
    const segment = wanted[index]!;
    const value = given[index]!;
    if (segment.startsWith(":")) {
      if (!value) return false;
      continue;
    }
    if (segment !== value) return false;
  }
  return true;
}

/** The rule that governs this request, or null when it is not one of ours. */
export function rateLimitRuleFor(method: string, pathname: string): RateLimitRule | null {
  const verb = method.toUpperCase();
  // A trailing slash names the same route: `/api/public/pass/` is not a way round
  // the counter.
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return rateLimitRules.find((rule) => rule.method === verb && pathMatchesRule(rule.pattern, path)) ?? null;
}

/**
 * Who is asking, or null when nobody can be named.
 *
 * `cf-connecting-ip` is set by Cloudflare and cannot be forged by the caller, so
 * it wins. The fallbacks cover local development and a same-worker call.
 *
 * Nobody named means **no counter at all**, deliberately. A shared "unknown"
 * bucket would let the first few honest requests lock out every other caller
 * that happened to reach us the same way — worse than no limit, because it
 * refuses real people and still does not stop a flood. Cloudflare always sets the
 * header for a visitor on our own domains, so this only affects a local run.
 */
export function rateLimitClientKey(
  get: (name: string) => string | null | undefined,
): string | null {
  const direct = get("cf-connecting-ip")?.trim();
  if (direct) return direct;
  const real = get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return null;
}

/** True once one caller has used up the allowance for this window. */
export function rateLimitExceeded(count: number, limit: number): boolean {
  return count > limit;
}

/** What a refused caller is told, and how long to wait before trying again. */
export function rateLimitRetryAfterSeconds(rule: RateLimitRule): number {
  return rule.windowSeconds;
}
