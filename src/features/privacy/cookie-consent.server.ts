import { getDb } from "@/lib/db.server";
import { cookieConsentRecords } from "@/lib/schema";

// The evidence half of the cookie banner.
//
// What a visitor agreed to has to be producible months later, which a value in
// their own localStorage cannot be: they can clear it, and we cannot read it
// back to show anyone. So every decision is appended here.
//
// The rows are appended, never updated in place: "they agreed in March and
// changed their mind in June" is a history, and rewriting the March row would
// destroy the very thing that is supposed to be provable.

export type CookieConsentDecision = "accept_all" | "decline_all" | "custom";

export type CookieConsentInput = {
  subjectKey: string;
  bannerVersion: string;
  decision: CookieConsentDecision;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
  /** The browser's clock, if it sent one. */
  decidedAt?: string | undefined;
  /** The site the choice was made on, taken from the request's own origin. */
  siteHost?: string | null;
};

/**
 * The moment the choice was made, in the one shape the column stores.
 *
 * A browser can send a clock set to 1999 or a string that is not a date at all,
 * so an unusable value falls back to our own clock rather than writing junk.
 */
export function normaliseDecidedAt(raw: string | undefined, now: Date = new Date()): string {
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return now.toISOString();
}

/**
 * Store one choice. Repeat submissions of the same choice at the same moment
 * are absorbed by the unique index, so a double-click writes one row and the
 * caller is not told which of the two it was.
 */
export async function recordCookieConsent(input: CookieConsentInput): Promise<{ stored: boolean }> {
  const decidedAt = normaliseDecidedAt(input.decidedAt);
  const db = await getDb();
  const inserted = await db
    .insert(cookieConsentRecords)
    .values({
      id: `ccr_${crypto.randomUUID()}`,
      subjectKey: input.subjectKey,
      bannerVersion: input.bannerVersion,
      decision: input.decision,
      functional: input.functional,
      analytics: input.analytics,
      marketing: input.marketing,
      siteHost: input.siteHost ?? null,
      decidedAt,
    })
    .onConflictDoNothing()
    .returning({ id: cookieConsentRecords.id });
  return { stored: inserted.length > 0 };
}
