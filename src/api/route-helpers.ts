import type { Context } from "hono";
import { ZodError } from "zod";

// Small helpers shared by the module endpoints on `ccos-api`.
//
// They exist so every module answers a refusal the same way: with a readable
// sentence and a status that matches the reason, instead of a generic 500 or a
// raw schema dump. No message is ever swallowed — it is classified here and
// still travels to the browser untouched.

/** The request body as JSON, or `{}` when it is not JSON at all. */
export async function readBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Database errors
//
// A driver error message is SQL, not a sentence: Drizzle reports
// `Failed query: select "id", "legal_name", "tin", …` and libSQL adds codes
// like `SQLITE_CONSTRAINT_UNIQUE`. Handing that to the browser publishes our
// table and column names to anyone who can provoke a failing query — an
// information leak with no upside, because no treasurer can act on it.
//
// These shapes are recognised and replaced with one plain sentence. The real
// text still goes to the log, so a fault is reported rather than swallowed.
// `src/api` answers through `messageFor` in 43 places, so this one rule covers
// every module instead of each route remembering to be careful.
// ---------------------------------------------------------------------------

const DATABASE_ERROR_SHAPES: RegExp[] = [
  /^failed query:/i,
  /DrizzleQueryError/,
  /SqliteError/,
  /LibsqlError/,
  /\blibsql\b/i,
  /^SQLITE_/i,
  /no such table/i,
  /no such column/i,
  /constraint failed/i,
  /UNIQUE constraint/i,
  /FOREIGN KEY constraint/i,
  /syntax error at or near/i,
];

/** The one sentence a caller gets when the fault is ours, not theirs. */
export const DATABASE_ERROR_MESSAGE = "Something went wrong on our side. Please try again.";

/**
 * Is this text a database or driver error rather than a sentence for a person?
 *
 * Exported so the rule can be tested directly, and so a future route can ask
 * before it decides what to show.
 */
export function looksLikeDatabaseError(text: string): boolean {
  return DATABASE_ERROR_SHAPES.some((shape) => shape.test(text));
}

/**
 * The sentence to show a caller for a thrown error.
 *
 * A schema refusal is turned into plain words instead of Zod's JSON report:
 * `[{ "code": "invalid_type", … }]` tells a church secretary nothing, while
 * "First name is required." says exactly what to fix. A database error is
 * replaced with a plain sentence and logged. Every other error keeps its own
 * message, because the guards' wording is the contract (`Cross-church access
 * denied.`, `Sign in required.`).
 */
export function messageFor(error: unknown): string {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    if (!issue) return "Check the details and try again.";
    const label = labelFor(issue.path);
    if (/^required$/i.test(issue.message) || /^invalid input/i.test(issue.message)) {
      return label ? `${label} is required.` : "Check the details and try again.";
    }
    if (!label || issue.message.toLowerCase().includes(label.toLowerCase())) return issue.message;
    return `${label}: ${issue.message}`;
  }
  if (error instanceof Error) {
    if (looksLikeDatabaseError(error.message)) {
      // Logged, never reasoned away: the detail is what makes a fault fixable.
      console.error("[api] database error:", error.message);
      return DATABASE_ERROR_MESSAGE;
    }
    return error.message;
  }
  return "Internal server error.";
}

/**
 * The HTTP status for a thrown message.
 *
 * The guards in `auth-session.server.ts` and `dev-access.server.ts` throw plain
 * errors with these sentences, so the wording is the contract:
 *   - no session            → 401
 *   - wrong tenant or role  → 403
 *   - a bad field or value  → 400
 *   - anything else         → 500, still with the real message
 */
export function refusalStatus(message: string): 400 | 401 | 403 | 429 | 500 {
  // The rate limiter has its own status, so a caller can tell "slow down" from
  // "you typed the wrong thing".
  if (/too many attempts/i.test(message)) return 429;
  // The console guard says "sign-in", a hyphenated spelling of the same refusal.
  if (/sign[\s-]?in/i.test(message)) return 401;
  if (
    /permission denied|cross-church|does not permit|demo church|same-origin|is platform owner only/i.test(
      message,
    )
  ) {
    return 403;
  }
  if (
    /required|must|invalid|choose|pick|not found|not right|incorrect|enter|larger|unsupported|at least|too many|unknown|expected/i.test(
      message,
    )
  ) {
    return 400;
  }
  return 500;
}

/** `firstName` → `First name`, so a message names a field the way a screen does. */
const labelOverrides: Record<string, string> = {
  // A usher does not know what a "member ref" is; the screen says it plainly.
  memberRef: "A member number or QR code",
  // Giving is credited to a person, so the empty box is "the member giving
  // belongs to", not a database column name.
  memberId: "The member this giving belongs to",
  fromAccountId: "The account the money leaves",
  toAccountId: "The account the money reaches",
  // Nested fields: the label names the thing a person fills in, not its parent
  // object ("draft" tells nobody which box is empty).
  toChurchId: "The church the member is moving to",
  effectiveOn: "The effective date",
  serviceDate: "The service date",
  serviceCategory: "The service",
  // A service time on the church website has a `name` too; naming the field
  // "name" would tell nobody which list entry is missing it.
  "services.name": "A service time name",
  "channels.provider": "A giving channel provider",
  "announcements.title": "An announcement title",
  counter1: "The first counter",
  counter2: "The second counter",
  receivedAt: "The date received",
  // A purge asks for the church's own address typed out, so the empty box is
  // named as the address rather than as a database column.
  confirmSlug: "The church address",
  // A prayer need sent from the church website asks the sender who they are, so
  // the empty box is named as their name, not as "requester name".
  requesterName: "Your name",
};

/**
 * The field a refusal is about, as a dotted path: `changes.firstName`.
 *
 * A screen needs to put the sentence beside the right box, and "First name is
 * required." alone does not say which one when a form edits many at once. A
 * list entry keeps its index (`lines.0.value`) because two rows can hold the
 * same field name and only one of them is wrong.
 *
 * Returns an empty string when the refusal is about the whole body - a wrong
 * type for the payload itself names no single box.
 */
export function fieldPathFor(error: unknown): string {
  if (!(error instanceof ZodError)) return "";
  const issue = error.issues[0];
  if (!issue || issue.path.length === 0) return "";
  return issue.path.join(".");
}

function labelFor(path: (string | number)[]): string {
  // The last name on the path is the box that is actually empty: for
  // `["draft", "toChurchId"]` that is "toChurchId", and for a plain field it is
  // the same single name. Naming the parent would send a person to the wrong
  // box, so the first string is not good enough.
  const strings = path.filter((part): part is string => typeof part === "string");
  const name = strings[strings.length - 1];
  if (!name) return "";
  const override = labelOverrides[name];
  if (override) return override;
  // A field inside a list is identified by its path, because "name" alone does
  // not say which box of which row is empty.
  const parent = strings.length > 1 ? strings[strings.length - 2] : undefined;
  if (parent && labelOverrides[`${parent}.${name}`])
    return labelOverrides[`${parent}.${name}`] ?? "";
  const words = name
    .replace(/_/g, " ")
    .replace(/([A-Z])/g, " $1")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
