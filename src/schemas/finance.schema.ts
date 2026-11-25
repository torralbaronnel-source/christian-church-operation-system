import { z } from "zod";
import { churchRefSchema } from "./common.schema";

// Re-exported so a module can take the tenant reference from the domain it
// already imports, instead of reaching into the primitives file as well.
export { churchRefSchema };

// The treasury: what a Sunday count, a gift and a payment look like on the wire.
//
// Money payloads are the ones worth having in one place. The same "choose the
// date received" rule was written three times in `finance.server.ts` alone, and a
// count that the worker accepts must be a count the entry form can also refuse
// before sending.

/**
 * One denomination line on a cash count: how many notes of one value.
 *
 * The value is a whole peso figure (20, 50, 100 ...) and the count cannot be
 * negative - a negative count is not a correction, it is a mistake.
 */
export const cashLineSchema = z.object({
  value: z.number().int().min(1),
  count: z.number().int().min(0).max(9999),
});

/** A Sunday count, entered by two people who must not be the same person. */
export const sundayBatchInputSchema = z.object({
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a service date."),
  serviceCategory: z.string().min(1, "Choose the service."),
  counter1: z.string().trim().min(1, "Name the first counter."),
  counter2: z.string().trim().min(1, "Name the second counter."),
  lines: z.array(cashLineSchema).max(20),
  onlineMinor: z.number().int().min(0).default(0),
  checksMinor: z.number().int().min(0).default(0),
  notes: z.string().optional(),
  targetAccountId: z.string().optional(),
  churchId: churchRefSchema,
});

/**
 * A gift: tithe, offering or a gift to a named campaign.
 *
 * `amount` stays text here because the entry box is text. The treasury parser
 * turns "1,250.50" into centavos once, in one place, rather than three handlers
 * each doing their own arithmetic.
 */
export const donationInputSchema = z.object({
  campaign: z.string().min(1, "Choose a campaign."),
  donorName: z.string().optional(),
  anonymous: z.boolean().default(false),
  method: z.enum(["cash", "bank-transfer", "check", "gcash", "maya", "in-kind"]),
  reference: z.string().optional(),
  amount: z.string().min(1, "Enter an amount."),
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date received."),
  fundId: z.string().optional(),
  notes: z.string().optional(),
  churchId: churchRefSchema,
});

/** A payment out: who is paid, for what, out of which fund. */
export const expenseInputSchema = z.object({
  payee: z.string().trim().min(1, "Enter who is being paid."),
  purpose: z.string().trim().min(1, "Describe the expense."),
  category: z.string().min(1, "Choose a budget category."),
  amount: z.string().min(1, "Enter an amount."),
  requestedBy: z.string().trim().min(1, "Name the requester."),
  fundId: z.string().optional(),
  ministryId: z.string().optional(),
  budgetId: z.string().optional(),
  attachmentUrl: z.string().optional(),
  churchId: churchRefSchema,
});

export type CashLinePayload = z.infer<typeof cashLineSchema>;
export type SundayBatchPayload = z.infer<typeof sundayBatchInputSchema>;
export type DonationPayload = z.infer<typeof donationInputSchema>;
export type ExpensePayload = z.infer<typeof expenseInputSchema>;
