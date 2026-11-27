// Turning a bot away, in the one place the decision is acted on.
//
// The rules live in `src/lib/bot-policy-directory.ts`; this is the refusal itself,
// shaped like every other refusal in this project: a 403 with a plain sentence a
// person can read, never an empty page.
//
// It deliberately writes **nothing**. An audit row per refused request would let
// a flood fill the database, which is the opposite of what a guard is for. A
// refusal for a bad bot is noise, so it goes to the worker log, where it belongs: `wrangler tail` shows it,
// the database never grows because of it, and there is nothing to purge later.
//
// Refused requests are also marked `noindex`, so a search engine that somehow
// sees one never files it as the page.

import { BAD_BOT_MESSAGE, botVerdict } from "./bot-policy-directory";

/**
 * The refusal for this request, or null when it may go on.
 *
 * `request.method` is part of the decision: a crawler's name is allowed to read
 * and refused on a write, because Googlebot never signs in.
 */
export function botRefusal(request: Request): Response | null {
  const verdict = botVerdict({
    userAgent: request.headers.get("user-agent"),
    method: request.method,
  });
  if (!verdict.refuse) return null;

  let path = "/";
  try {
    path = new URL(request.url).pathname;
  } catch {
    // A request we cannot parse is still a request we can refuse.
  }
  console.warn(`[bot-guard] refused ${verdict.label} on ${request.method} ${path}`);

  return new Response(verdict.reason ?? BAD_BOT_MESSAGE, {
    status: 403,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // Never let a refusal be kept as if it were the page.
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "x-content-type-options": "nosniff",
    },
  });
}
