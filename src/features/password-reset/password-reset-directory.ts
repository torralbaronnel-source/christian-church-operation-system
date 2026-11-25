// Pure rules for the self-service "forgot password" flow.
//
// A reset link is the one place where a stranger holding a URL can take over an
// account, so every decision about it lives here, away from the network: how long
// it lives, what the link looks like, and the single sentence the request form
// answers with. The server and the screen both read these, so the two can never
// disagree about how long a link lasts or where it points.

/** Fifteen minutes: long enough to find the mail, short enough to be worthless later. */
export const RESET_TOKEN_TTL_SECONDS = 900;

/** How long a person is told the link lasts, in whole minutes. */
export const RESET_TOKEN_TTL_MINUTES = RESET_TOKEN_TTL_SECONDS / 60;

/**
 * How many links one address may ask for in a quarter hour. Deliberately tighter
 * than the sign-in limit: every request sends a real email, and an unthrottled
 * form is a way to flood somebody's inbox.
 */
export const RESET_REQUEST_LIMIT = 3;

/** Search-parameter names, shared by the emailed link and the sign-in screen. */
export const RESET_SEARCH_KEY = "reset";
export const FORGOT_SEARCH_KEY = "forgot";

/**
 * The one answer the request form ever gives.
 *
 * Deliberately identical whether or not the address belongs to an account: a
 * form that says "no such email here" is a free way to find out who works at a
 * church. The wording still tells a real person what to do next.
 */
export function resetRequestAcknowledgement(): string {
  return `If that address belongs to a portal account at this church, a reset link is on its way. It lasts ${RESET_TOKEN_TTL_MINUTES} minutes.`;
}

/** What a dead, already-used or made-up link says — one sentence for all three. */
export function resetLinkProblem(): string {
  return "That reset link is no longer valid. Ask for a new one from the sign-in page.";
}

/**
 * A quick shape check before the database is touched. A real token is 32 random
 * bytes written as 64 hex characters; anything else cannot be one, so it costs
 * nothing to refuse it early.
 */
export function tokenLooksLikeReset(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token.trim().toLowerCase());
}

/** Where a church signs in. Kept in one place so a link never lands nowhere. */
function loginPath(churchSlug: string): string {
  return `/login?church=${encodeURIComponent(churchSlug.trim().toLowerCase())}`;
}

/** The link the member clicks inside the email. */
export function resetLinkFor(baseUrl: string, churchSlug: string, token: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return `${base}${loginPath(churchSlug)}&${RESET_SEARCH_KEY}=${encodeURIComponent(token)}`;
}

/** The "forgot password?" link the sign-in screen shows for a known church. */
export function forgotLinkFor(baseUrl: string, churchSlug: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return `${base}${loginPath(churchSlug)}&${FORGOT_SEARCH_KEY}=1`;
}

/**
 * The reset form's own checks, in the order a person meets them.
 *
 * The password rule itself is shared with the settings screen; this only adds
 * the confirmation box, because a mistyped new password locks a member out of
 * the account they were trying to get back into.
 */
export function resetFormProblem(input: {
  password: string;
  confirm: string;
  ruleProblem: string | null;
}): string | null {
  if (!input.password.trim()) return "Enter your new password.";
  if (input.ruleProblem) return input.ruleProblem;
  if (input.password !== input.confirm) return "The two passwords do not match.";
  return null;
}
