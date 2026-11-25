import type { Context } from "hono";
import { refusalStatus, messageFor, fieldPathFor } from "../route-helpers";

// One answer shape for a refused request.
//
// The sentence itself is decided in `route-helpers.ts`, which owns the wording
// for every module; this file only owns the reply. It exists so the validation
// middleware and any later module handler answer a refusal the same way instead
// of each writing `messageFor` + `refusalStatus` + `c.json` again.

/**
 * The reply for a refused request: a readable sentence, a fitting status, and -
 * when the refusal names one box - the field path a form can mark.
 *
 * `field` is additive: a caller that ignores it is unaffected, and an error that
 * names no single box (a guard refusal, a wrong payload type) carries no `field`
 * at all, so its body is exactly the sentence it always was.
 */
export function refusalReply(c: Context, error: unknown): Response {
  const message = messageFor(error);
  const field = fieldPathFor(error);
  return c.json(field ? { error: message, field } : { error: message }, refusalStatus(message));
}
