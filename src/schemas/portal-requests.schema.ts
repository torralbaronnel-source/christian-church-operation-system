import { z } from "zod";

// A church asking for its own address on COSS.life, and the staff reply.
//
// The only payload here that a stranger may send. That makes it the one most
// worth checking twice: every field is bounded, and a filled honeypot means the
// sender was a script rather than a pastor.

/** The application form on the platform website. */
export const portalRequestSubmitSchema = z.object({
  churchName: z.string().trim().min(2, "Church name is required."),
  desiredSlug: z.string().trim().min(1, "The address you would like is required."),
  denominationOrNetwork: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1, "City is required."),
  province: z.string().trim().min(1, "Province is required."),
  requesterFullName: z.string().trim().min(2, "Your full name is required."),
  requesterRole: z.string().trim().min(2, "Your role in the church is required."),
  requesterEmail: z.string().trim().email("Enter a valid email address."),
  requesterPhone: z.string().trim().min(7, "A mobile number is required."),
  approxCongregationSize: z.string().trim().min(1, "Choose your congregation size."),
  currentSystemUsed: z.string().trim().max(160).optional(),
  requestReason: z
    .string()
    .trim()
    .min(20, "Tell us in a sentence what you need \u2014 at least 20 characters."),
  targetLaunchDate: z.string().trim().max(60).optional(),
  priorityModules: z.array(z.string()).max(20).optional(),
  // The honeypot. A person leaves it empty; a bot fills every field it finds.
  website: z.string().optional(),
});

/** Moving an application along, with a note for the trail. */
export const portalRequestReviewSchema = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  status: z.enum(["pending", "under_review", "approved"]).optional(),
  reviewerNotes: z.string().max(2000).nullable().optional(),
});

/** Declining an application: the reason is required, the email is not. */
export const portalRequestRejectSchema = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  reason: z.string().trim().min(3, "Enter why the request is being declined."),
  notify: z.boolean().default(true),
});

/** Approving an application: this is what opens the church's door. */
export const portalRequestApproveSchema = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  reviewerNotes: z.string().max(2000).nullable().optional(),
  sendWelcomeEmail: z.boolean().default(true),
});

/** Naming one application, for the detail and activity endpoints. */
export const portalRequestIdSchema = z.object({
  id: z.string().trim().min(1, "Choose a request."),
});

export type PortalRequestSubmitPayload = z.infer<typeof portalRequestSubmitSchema>;
export type PortalRequestReviewPayload = z.infer<typeof portalRequestReviewSchema>;
export type PortalRequestRejectPayload = z.infer<typeof portalRequestRejectSchema>;
export type PortalRequestApprovePayload = z.infer<typeof portalRequestApproveSchema>;
