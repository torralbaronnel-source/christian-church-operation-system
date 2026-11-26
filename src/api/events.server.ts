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
  eventCoverUploadInputSchema,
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
      body: data.body,
      coverImageUrl: data.coverImageUrl,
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

// The one control that opens and closes an event's check-in desk. The old
// `/complete` route only ever closed it, so an usher who locked the desk early
// had no way back; the flag says which way the switch is being thrown.
eventsApi.post("/checkin-toggle", async (c) => {
  const data = z
    .object({
      id: z.string().min(1),
      open: z.boolean(),
      actorRole: z.string().trim().min(1),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "events", "write");
  const { setCheckinOpen } = await import("@/features/events/events.server");
  return c.json(await setCheckinOpen(data.id, data.open, rolePinned, access.churchId));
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

// A church uploads the picture printed on an event's card.
//
// The bytes go into the church's own folder in the bucket, and the caller gets
// back the address to save on the event. The key carries the church id, so one
// church's photo can never land on another's card.
eventsApi.post("/cover", async (c) => {
  const data = eventCoverUploadInputSchema.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "events", "write");
  const { churchObjectKey, uploadProblem } = await import("@/lib/storage-rules");
  const { putObject, publicObjectUrl } = await import("@/lib/storage.server");

  const bytes = Uint8Array.from(atob(data.dataBase64), (char) => char.charCodeAt(0));
  const problem = uploadProblem({
    category: "events",
    contentType: data.contentType,
    byteLength: bytes.length,
  });
  if (problem) return c.json({ error: problem }, 400);

  const key = churchObjectKey({
    churchId: access.churchId,
    category: "events",
    fileName: data.fileName,
  });
  await putObject(key, bytes, data.contentType);
  return c.json({ ok: true, url: publicObjectUrl(key), key });
});

eventsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
