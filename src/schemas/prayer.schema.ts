import { z } from "zod";
import { churchRefSchema, optionalEmailSchema } from "./common.schema";

// Re-exported so the endpoint module imports its tenant reference from the same
// place as its payloads.
export { churchRefSchema };

// A prayer need, and who is allowed to see it.
//
// Three tiers, because a church keeps three kinds of confidence: what may hang
// on the public wall, what the intercessory team may read, and what stays with
// the pastors. The tier travels with the request from the moment it is written,
// so it can never be widened later by a filter that forgot to ask.

export const prayerTierSchema = z.enum(["public", "intercessory", "pastoral"]);

export const prayerUrgencySchema = z.enum(["normal", "urgent", "critical"]);

/** The fields both the public wall and the member portal collect. */
export const prayerSubmissionFields = {
  title: z.string().trim().min(4, "Give the request a short title.").max(120),
  description: z
    .string()
    .trim()
    .min(10, "Write at least a sentence about what to pray for.")
    .max(2000),
  category: z.string().trim().max(40).optional(),
  confidentiality: prayerTierSchema.default("public"),
  urgency: prayerUrgencySchema.default("normal"),
  isAnonymous: z.boolean().default(false),
  requesterEmail: optionalEmailSchema,
  requesterPhone: z.string().trim().max(30).optional(),
  // The honeypot. A person leaves it empty; a bot fills every field it finds.
  website: z.string().optional(),
};

/** A prayer need typed by somebody already signed in to their church. */
export const portalPrayerSubmitSchema = z.object({
  ...prayerSubmissionFields,
  churchId: churchRefSchema,
  requesterName: z.string().trim().max(120).optional(),
});

/**
 * A prayer need typed on a church's own website by a stranger.
 *
 * The church is named by the address they are on (`slug`), never by the body - a
 * visitor cannot post onto another church's wall by editing the request.
 */
export const publicPrayerSubmitSchema = z.object({
  ...prayerSubmissionFields,
  slug: z.string().trim().min(1),
  requesterName: z
    .string()
    .trim()
    .min(2, "Your name is required \u2014 or tick that you would like to stay anonymous."),
});

/** Naming one request on this church's wall. */
export const prayerTargetSchema = z.object({
  churchId: churchRefSchema,
  id: z.string().trim().min(1, "Choose a request."),
});

/** "Let it onto the wall" or "hide it again". */
export const prayerApproveSchema = z.object({
  churchId: churchRefSchema,
  id: z.string().trim().min(1, "Choose a request."),
  approved: z.boolean(),
});

/** Marking a need answered, with the line the family will read. */
export const prayerPraiseSchema = z.object({
  churchId: churchRefSchema,
  id: z.string().trim().min(1, "Choose a request."),
  praiseReport: z.string().trim().min(3, "Write a line about how God answered.").max(2000),
});

/** The pastors' own note and follow-up owner, never shown on the wall. */
export const prayerPastoralNoteSchema = z.object({
  churchId: churchRefSchema,
  id: z.string().trim().min(1, "Choose a request."),
  notes: z.string().trim().min(3, "Write at least a short note.").max(2000),
  assignedPastorId: z.string().trim().min(1).nullish(),
});

export type PrayerTier = z.infer<typeof prayerTierSchema>;
export type PortalPrayerSubmitPayload = z.infer<typeof portalPrayerSubmitSchema>;
export type PublicPrayerSubmitPayload = z.infer<typeof publicPrayerSubmitSchema>;
export type PrayerPastoralNotePayload = z.infer<typeof prayerPastoralNoteSchema>;
