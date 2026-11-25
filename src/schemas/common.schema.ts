import { z } from "zod";

// Shared request primitives for the `ccos-api` worker.
//
// Before this file every endpoint module spelled the same rules out again:
// `z.object({ churchId: z.string().optional() })` existed in eight files, the
// date regex in six, the "choose the date received" wording in three. Two
// copies of a rule drift - one gets `.max(120)` and the other does not - and a
// caller then meets two different answers for the same mistake.
//
// One definition per rule, imported everywhere, so a screen and the worker can
// disagree about nothing.

/**
 * A CCOS record identifier (`cch_`, `ppl_`, `mem_`, `tx_`, `evt_` ...).
 *
 * Deliberately loose about shape: identifiers are minted by the database, and a
 * stricter pattern here would only ever refuse a real row.
 */
export const idSchema = z
  .string({ required_error: "ID is required." })
  .trim()
  .min(3, "Identifier is too short.")
  .max(64, "Identifier is too long.");

/** An identifier the caller may leave out, for "the session's church". */
export const optionalIdSchema = z.string().trim().min(1).max(64).optional();

/**
 * The tenant reference a module body may carry.
 *
 * `nullish` on purpose: a screen sends `null` (no church chosen yet), omits the
 * key entirely, or names one. All three mean "resolve it from the session", and
 * the guard - never the body - decides which church is really touched.
 */
export const churchRefSchema = z.string().min(1).nullish();

/** The body of a route that needs nothing but an optional tenant reference. */
export const churchOnlyInputSchema = z.object({ churchId: z.string().optional() });

/**
 * A tenant reference plus the acting role some legacy routes still send.
 *
 * The role is pinned to `church-admin` by the guard; it is accepted so an older
 * client keeps working, not because it grants anything.
 */
export const churchActorInputSchema = z.object({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

/**
 * A permanent church address (`grace-manila`).
 *
 * Lowercase letters, digits and single hyphens, so it reads the same in a URL,
 * in a certificate and in an email.
 */
export const churchSlugSchema = z
  .string({ required_error: "Church domain address is required." })
  .trim()
  .toLowerCase()
  .min(3, "Address must be at least 3 characters.")
  .max(48, "Address cannot exceed 48 characters.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use only lowercase letters, numbers, and hyphens (e.g. grace-manila).",
  );

/** A normalized email address: trimmed and lowercased, so lookups match. */
export const emailSchema = z
  .string({ required_error: "Email address is required." })
  .trim()
  .toLowerCase()
  .email("Enter a valid email address (e.g. pastor@church.org).");

/** An email a person may leave blank ("none on file" is a real answer). */
export const optionalEmailSchema = z
  .union([z.string().trim().toLowerCase().email("Enter a valid email address."), z.literal("")])
  .optional();

/**
 * A Philippine mobile number, normalized to E.164 (`+639171234567`).
 *
 * Accepts the three ways people actually write it - `0917 123 4567`,
 * `+63 917 123 4567`, `9171234567` - and stores one shape, so a text message
 * and a directory search both work.
 */
export const philippinePhoneSchema = z
  .string({ required_error: "Mobile number is required." })
  .trim()
  .regex(
    /^(?:(?:\+63|0063|0)?\s?9\d{2}[\s.-]?\d{3}[\s.-]?\d{4})$/,
    "Enter a valid Philippine mobile number (e.g. 0917 123 4567).",
  )
  .transform((value) => {
    const digits = value.replace(/\D/g, "");
    if (digits.startsWith("639")) return `+${digits}`;
    if (digits.startsWith("09")) return `+63${digits.slice(1)}`;
    if (digits.startsWith("9")) return `+63${digits}`;
    return value;
  });

/** A phone number that may be left blank. */
export const optionalPhoneSchema = z
  .union([philippinePhoneSchema, z.literal("")])
  .optional();

/**
 * A money amount as a whole peso figure, at least 1.
 *
 * Amounts travel as integers (centavos are added at the treasury layer) so no
 * rounding error can ever change a receipt by a few centavos.
 */
export const positiveAmountSchema = z
  .number({ required_error: "Amount is required." })
  .int("Amount must be a whole number.")
  .positive("Amount must be greater than zero.")
  .max(10_000_000, "Amount exceeds maximum transaction limit.");

/** A calendar date written the way an HTML date input sends it. */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date (YYYY-MM-DD).");

/** A clock time (`HH:MM`), which may be left empty. */
export const clockSchema = z
  .string()
  .regex(/^\d{2}:\d{2}$/, "Use a HH:MM time.")
  .optional()
  .or(z.literal(""));

/**
 * The filter and paging query every list endpoint shares.
 *
 * Numbers arrive as text in a URL, so they are coerced: `?page=2` is the number
 * two. The cap of 100 keeps one screen from asking for a whole table.
 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().optional(),
  sortBy: z.string().trim().optional(),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
