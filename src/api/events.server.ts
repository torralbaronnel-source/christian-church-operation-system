import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { attendanceMethods } from "@/features/events/events-directory";
import type { CheckinInput } from "@/features/events/events-directory";
import type { EventsSnapshot } from "@/features/events/events.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The Schedule Event and Attendance endpoints, served by the `ccos-api` worker.
//
// Transport only: each handler parses the same input, calls the same
// `requirePortalAccess(…, "events" | "attendance", …)` guard and the same
// `events.server.ts` function the app used to call in-process. The acting role
// is pinned to `church-admin` here exactly as it was pinned in the app.

const churchRef = z.string().min(1).nullish();
const rolePinned = "church-admin";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an event date.");
const clock = z
  .string()
  .regex(/^\d{2}:\d{2}$/, "Use a HH:MM time.")
  .optional()
  .or(z.literal(""));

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

const checkinInput = z.object({
  eventId: z.string().min(1, "Choose an event first."),
  memberRef: z.string().trim().min(1, "Scan a QR code or enter a member number."),
  memberName: z.string().optional(),
  ministry: z.string().optional(),
  method: z.enum(attendanceMethods),
  actorRole: z.string().trim().min(1),
  churchId: churchRef,
});

export const eventsApi = new Hono();

eventsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

eventsApi.post("/list", async (c) => {
  const data = z.object({ churchId: churchRef }).parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "events", "read");
  const { loadEvents } = await import("@/features/events/events.server");
  return c.json(await loadEvents(access.churchId));
});

eventsApi.post("/create", async (c) => {
  const data = newEvent.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "events", "write");
  const { createEvent } = await import("@/features/events/events.server");
  return c.json(
    await createEvent({
      churchId: access.churchId,
      title: data.title,
      description: data.description,
      location: data.location,
      eventDate: data.eventDate,
      startsAt: data.startsAt || undefined,
      endsAt: data.endsAt || undefined,
      ministry: data.ministry,
      capacity: data.capacity ?? null,
      createdByRole: rolePinned,
    }),
  );
});

eventsApi.post("/update", async (c) => {
  const data = eventChange.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "events", "write");
  const { updateEvent } = await import("@/features/events/events.server");
  return c.json(
    await updateEvent(
      data.id,
      {
        ...data.changes,
        startsAt: data.changes.startsAt || undefined,
        endsAt: data.changes.endsAt || undefined,
        capacity: data.changes.capacity ?? null,
      },
      rolePinned,
      access.churchId,
    ),
  );
});

eventsApi.post("/complete", async (c) => {
  const data = z
    .object({ id: z.string().min(1), actorRole: z.string().trim().min(1), churchId: churchRef })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "events", "write");
  const { completeEvent } = await import("@/features/events/events.server");
  return c.json(await completeEvent(data.id, rolePinned, access.churchId));
});

eventsApi.post("/attendance", async (c) => {
  const data = z
    .object({ eventId: z.string().min(1, "Choose an event."), churchId: churchRef })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "attendance", "read");
  const { loadAttendance } = await import("@/features/events/events.server");
  return c.json(await loadAttendance(data.eventId, access.churchId));
});

eventsApi.post("/checkin", async (c) => {
  const data = checkinInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "attendance", "write");
  const { markPresent } = await import("@/features/events/events.server");
  const input: CheckinInput = {
    eventId: data.eventId,
    memberRef: data.memberRef,
    memberName: data.memberName,
    ministry: data.ministry,
    method: data.method,
    actorRole: rolePinned,
    churchId: access.churchId,
  };
  return c.json(await markPresent(input));
});

// Recorded attendance is permanent: the app answered this itself rather than
// touching the database, so the worker gives the same answer.
eventsApi.post("/undo-checkin", (c) =>
  c.json({ ok: false, error: "Recorded attendance cannot be removed." }),
);

eventsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
