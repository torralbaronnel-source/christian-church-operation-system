import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { attendanceMethods } from "@/features/events/events-directory";
import type { CheckinInput } from "@/features/events/events-directory";
import type { EventsSnapshot } from "@/features/events/events.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import {
  churchRefSchema,
  eventCheckinInputSchema,
  eventCreateInputSchema,
  eventUpdateInputSchema,
} from "@/schemas/events.schema";

// The Schedule Event and Attendance endpoints, served by the `ccos-api` worker.
//
// Transport only: each handler parses the same input, calls the same
// `requirePortalAccess(…, "events" | "attendance", …)` guard and the same
// `events.server.ts` function the app used to call in-process. The acting role
// is pinned to `church-admin` here exactly as it was pinned in the app.

const churchRef = churchRefSchema;
const rolePinned = "church-admin";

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
  const data = eventCreateInputSchema.parse(await readBody(c));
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
  const data = eventUpdateInputSchema.parse(await readBody(c));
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
  const data = eventCheckinInputSchema.parse(await readBody(c));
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
