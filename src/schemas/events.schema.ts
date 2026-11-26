import { z } from "zod";
import { attendanceMethods } from "@/features/events/events-directory";
import { churchRefSchema, clockSchema, isoDateSchema } from "./common.schema";

// Re-exported so the endpoint module imports its tenant reference from the same
// place as its payloads.
export { churchRefSchema };

// The church calendar, and who showed up.
//
// A check-in is written by a scanner at the door, so its payload is the one most
// exposed to nonsense: a stray QR read, a half-typed member number, a double tap.
// The rules live here so the same nonsense is refused the same way whether it
// arrives from the desk, the phone or a retry.

/** A new calendar entry. */
export const eventCreateInputSchema = z.object({
  title: z.string().trim().min(1, "Enter an event title."),
  description: z.string().optional(),
  /** The long story printed on the public calendar. */
  body: z.string().max(4000, "Keep the story under 4,000 characters.").optional(),
  /** A picture already uploaded to the church's storage. */
  coverImageUrl: z.string().trim().max(1000).optional(),
  location: z.string().trim().min(1, "Enter the event location."),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an event date."),
  startsAt: clockSchema,
  endsAt: clockSchema,
  ministry: z.string().optional(),
  capacity: z.number().int().min(0).max(100000).nullish(),
  createdByRole: z.string().trim().min(1, "A role is required."),
  churchId: churchRefSchema,
});

/** An edit to an existing entry: only the fields that changed. */
export const eventUpdateInputSchema = z.object({
  id: z.string().min(1),
  actorRole: z.string().trim().min(1),
  churchId: churchRefSchema,
  changes: z.object({
    title: z.string().trim().min(1).optional(),
    description: z.string().optional(),
    body: z.string().max(4000, "Keep the story under 4,000 characters.").optional(),
    coverImageUrl: z.string().trim().max(1000).optional(),
    location: z.string().trim().min(1).optional(),
    eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an event date.").optional(),
    startsAt: clockSchema,
    endsAt: clockSchema,
    ministry: z.string().optional(),
    capacity: z.number().int().min(0).max(100000).nullish(),
  }),
});

/**
 * One arrival at an event.
 *
 * `memberRef` is whatever the scanner read or the usher typed - a QR code or a
 * member number - and it is the lookup key, so it may not be blank.
 */
export const eventCheckinInputSchema = z.object({
  eventId: z.string().min(1, "Choose an event first."),
  memberRef: z.string().trim().min(1, "Scan a QR code or enter a member number."),
  memberName: z.string().optional(),
  ministry: z.string().optional(),
  method: z.enum(attendanceMethods),
  actorRole: z.string().trim().min(1),
  churchId: churchRefSchema,
});

/** The picture a church uploads for an event's card. */
export const eventCoverUploadInputSchema = z.object({
  fileName: z.string().trim().min(1, "Choose a photo to upload."),
  contentType: z.string().trim().min(1),
  dataBase64: z.string().min(1, "Choose a photo to upload."),
  churchId: churchRefSchema,
});

export type EventCreatePayload = z.infer<typeof eventCreateInputSchema>;
export type EventUpdatePayload = z.infer<typeof eventUpdateInputSchema>;
export type EventCheckinPayload = z.infer<typeof eventCheckinInputSchema>;
