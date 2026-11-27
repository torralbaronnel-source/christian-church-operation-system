import { apiRequest } from "@/lib/api-client";
import type { AttendanceSnapshot, CheckinRecord, EventRecord } from "./events-directory";
import type { EventsResult } from "./events.server";
import type { SharedScope } from "@/features/organization/shared-scope";

// Client-callable event and attendance functions.
//
// They travel to the `ccos-api` worker now, so the app itself holds no event
// endpoint. The exported names, argument shapes and return types are unchanged,
// so every screen that calls them needed no edit. The church is still decided
// inside `requirePortalAccess` from the session cookie, never from the body.

/**
 * `churchId` is written `| undefined` on purpose: callers pass
 * `churchId: maybeUndefined` and the project compiles with
 * `exactOptionalPropertyTypes`, so the key must be allowed to carry undefined.
 * The worker schema still treats it as optional.
 */
type ChurchRef = { churchId?: string | null | undefined };

export const loadEventsFn = (input?: { data?: ChurchRef }) =>
  apiRequest<{ events: EventRecord[]; source: "saved" | "empty"; scope?: SharedScope }>("/api/events/list", {
    method: "POST",
    body: input?.data ?? {},
  });

export const createEventFn = (input: {
  data: {
    title: string;
    description?: string | undefined;
    body?: string | undefined;
    coverImageUrl?: string | undefined;
    location: string;
    eventDate: string;
    startsAt?: string | undefined;
    endsAt?: string | undefined;
    ministry?: string | undefined;
    capacity?: number | null | undefined;
    createdByRole: string;
  } & ChurchRef;
}) =>
  apiRequest<EventsResult<EventRecord>>("/api/events/create", {
    method: "POST",
    body: { ...input.data, createdByRole: "church-admin" },
  });

export const updateEventFn = (input: {
  data: {
    id: string;
    actorRole: string;
    changes: {
      title?: string;
      description?: string;
      body?: string;
      coverImageUrl?: string;
      location?: string;
      eventDate?: string;
      startsAt?: string | undefined;
      endsAt?: string | undefined;
      ministry?: string;
      capacity?: number | null | undefined;
    };
  } & ChurchRef;
}) =>
  apiRequest<EventsResult<EventRecord>>("/api/events/update", {
    method: "POST",
    body: { ...input.data, actorRole: "church-admin" },
  });

export const setCheckinOpenFn = (input: {
  data: { id: string; open: boolean; actorRole: string } & ChurchRef;
}) =>
  apiRequest<EventsResult<EventRecord>>("/api/events/checkin-toggle", {
    method: "POST",
    body: { ...input.data, actorRole: "church-admin" },
  });

export const loadAttendanceFn = (input: { data: { eventId: string } & ChurchRef }) =>
  apiRequest<AttendanceSnapshot>("/api/events/attendance", { method: "POST", body: input.data });

export const markPresentFn = (input: {
  data: {
    eventId: string;
    memberRef: string;
    memberName?: string | undefined;
    ministry?: string | undefined;
    method: string;
    actorRole: string;
  } & ChurchRef;
}) =>
  apiRequest<EventsResult<CheckinRecord>>("/api/events/checkin", {
    method: "POST",
    body: { ...input.data, actorRole: "church-admin" },
  });

// The picture printed on an event's card. The bytes travel as base64 because
// the endpoint takes one JSON body; the address it returns is what gets saved.
export const uploadEventCoverFn = (input: {
  data: {
    fileName: string;
    contentType: string;
    dataBase64: string;
  } & ChurchRef;
}) =>
  apiRequest<{ ok: true; url: string; key: string }>("/api/events/cover", {
    method: "POST",
    body: input.data,
  });

// Recorded attendance is permanent; the worker answers this one itself.
export const undoCheckinFn = (input: { data: { id: string } & ChurchRef }) =>
  apiRequest<EventsResult<true>>("/api/events/undo-checkin", {
    method: "POST",
    body: input.data,
  });
