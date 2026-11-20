import { requirePortalAccess } from "@/lib/auth-session.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  attendanceMethods,
  type AttendanceSnapshot,
  type CheckinInput,
  type CheckinRecord,
  type EventRecord,
} from "./events-directory";
import { markPresent, type EventsResult, type EventsSnapshot } from "./events.server";

// Client-callable server functions for Schedule Event + Attendance.
// They only validate input; database work stays in events.server.ts.

const churchRef = z.string().min(1).nullish();

export const loadEventsFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: churchRef }).catch({ churchId: undefined }).parse(data ?? {}),
  )
  .handler(async ({ data }): Promise<EventsSnapshot> => {
    const access = await requirePortalAccess(data.churchId, "events", "read"); data.churchId = access.churchId;
    const { loadEvents } = await import("./events.server");
    return loadEvents(data.churchId);
  });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an event date.");
const clock = z.string().regex(/^\d{2}:\d{2}$/, "Use a HH:MM time.").optional().or(z.literal(""));

const newEvent = z.object({
  title: z.string().trim().min(1, "Enter an event title."),
  description: z.string().optional(),
  location: z.string().trim().min(1, "Enter the event location."),
  eventDate: isoDate,
  startsAt: clock,
  endsAt: clock,
  ministry: z.string().optional(),
  capacity: z.number().int().min(0).max(100000).nullish(),
  createdByRole: z.string().trim().min(1, "A role is required."),
  churchId: churchRef,
});

export const createEventFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => newEvent.parse(data))
  .handler(async ({ data }): Promise<EventsResult<EventRecord>> => {
    const access = await requirePortalAccess(data.churchId, "events", "write"); data.churchId = access.churchId; data.createdByRole = "church-admin";
    const { createEvent } = await import("./events.server");
    return createEvent({
      churchId: data.churchId,
      title: data.title,
      description: data.description,
      location: data.location,
      eventDate: data.eventDate,
      startsAt: data.startsAt || undefined,
      endsAt: data.endsAt || undefined,
      ministry: data.ministry,
      capacity: data.capacity ?? null,
      createdByRole: data.createdByRole,
    });
  });

const eventChange = z.object({
  id: z.string().min(1),
  actorRole: z.string().trim().min(1),
  churchId: churchRef,
  changes: z.object({
    title: z.string().trim().min(1).optional(),
    description: z.string().optional(),
    location: z.string().trim().min(1).optional(),
    eventDate: isoDate.optional(),
    startsAt: clock,
    endsAt: clock,
    ministry: z.string().optional(),
    capacity: z.number().int().min(0).max(100000).nullish(),
  }),
});

export const updateEventFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => eventChange.parse(data))
  .handler(async ({ data }): Promise<EventsResult<EventRecord>> => {
    const access = await requirePortalAccess(data.churchId, "events", "write"); data.churchId = access.churchId; data.actorRole = "church-admin";
    const { updateEvent } = await import("./events.server");
    return updateEvent(
      data.id,
      {
        ...data.changes,
        startsAt: data.changes.startsAt || undefined,
        endsAt: data.changes.endsAt || undefined,
        capacity: data.changes.capacity ?? null,
      },
      data.actorRole,
      data.churchId,
    );
  });

export const completeEventFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({ id: z.string().min(1), actorRole: z.string().trim().min(1), churchId: churchRef })
      .parse(data),
  )
  .handler(async ({ data }): Promise<EventsResult<EventRecord>> => {
    const access = await requirePortalAccess(data.churchId, "events", "write"); data.churchId = access.churchId; data.actorRole = "church-admin";
    const { completeEvent } = await import("./events.server");
    return completeEvent(data.id, data.actorRole, data.churchId);
  });

export const loadAttendanceFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ eventId: z.string().min(1), churchId: churchRef }).parse(data),
  )
  .handler(async ({ data }): Promise<AttendanceSnapshot> => {
    const access = await requirePortalAccess(data.churchId, "attendance", "read"); data.churchId = access.churchId;
    const { loadAttendance } = await import("./events.server");
    return loadAttendance(data.eventId, data.churchId);
  });

const checkinInput = z.object({
  eventId: z.string().min(1, "Choose an event first."),
  memberRef: z.string().trim().min(1, "Scan a QR code or enter a member number."),
  memberName: z.string().optional(),
  ministry: z.string().optional(),
  method: z.enum(attendanceMethods),
  actorRole: z.string().trim().min(1),
  churchId: churchRef,
});

export const markPresentFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => checkinInput.parse(data))
  .handler(async ({ data }): Promise<EventsResult<CheckinRecord>> => { const access = await requirePortalAccess(data.churchId, "attendance", "write"); data.churchId = access.churchId; data.actorRole = "church-admin"; return markPresent(data as CheckinInput); });

export const undoCheckinFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1), churchId: churchRef }).parse(data))
  .handler(async (): Promise<EventsResult<true>> => ({ ok: false, error: "Recorded attendance cannot be removed." }));
