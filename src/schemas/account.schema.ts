import { z } from "zod";

// How one person's workspace looks and behaves.
//
// This is the Settings payload. It lives here because the same shape is saved by
// the profile form and read back by the shell that draws the sidebar, the table
// density and the 24-hour clock - three places that must agree.

/**
 * The saved workspace profile.
 *
 * Most fields are required because the form always sends the whole profile: a
 * half-sent profile would silently reset a preference the person never touched.
 * The three that carry `.default` were added after screens were already in use,
 * so an older client keeps working and gets the default.
 */
export const accountProfileDraftSchema = z.object({
  fullName: z.string(),
  jobTitle: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  churchName: z.string().nullable().optional(),
  density: z.enum(["comfortable", "compact"]),
  landingPath: z.string().min(1),
  sidebarCollapsed: z.boolean(),
  clock24h: z.boolean(),
  // Older clients do not send these yet, so each one falls back to the default
  // rather than refusing an otherwise valid save.
  themeMode: z.enum(["light", "dark", "system"]).default("light"),
  scannerBeep: z.boolean().default(true),
  lineupAlerts: z.boolean().default(true),
  eventReminders: z.boolean().default(true),
  givingReceipts: z.boolean().default(true),
  emergencyContactName: z.string().nullable().optional(),
  emergencyContactPhone: z.string().nullable().optional(),
});

/**
 * The tenant a read or write is about, tolerant of nonsense.
 *
 * `.catch` rather than `.parse`-and-refuse: a body that is not an object at all
 * still means "use the session's church", which is what an empty read wants. The
 * guard decides the real church either way.
 */
export const accountScopeInputSchema = z
  .object({ churchId: z.string().min(1).nullish() })
  .catch({ churchId: undefined });

export type AccountProfileDraftPayload = z.infer<typeof accountProfileDraftSchema>;
