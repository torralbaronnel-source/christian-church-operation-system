import { apiRequest } from "@/lib/api-client";
import type { PersonChange, PersonInput, PersonRecord } from "./people-directory";
import type { PeopleResult } from "./people.server";

// Client-callable functions for the `/dev` People Desk.
//
// They travel to the `ccos-api` worker now. Names, argument shapes and return
// types are unchanged; `people.server.ts` still calls `requireDevAccess()` on
// every function, so a platform staff session is still required.
//
// `churchId` is written `| undefined` because callers hand over a possibly
// undefined value and the project compiles with `exactOptionalPropertyTypes`.
export const listPeopleFn = (input: { data: { churchId?: string | undefined | null } }) =>
  apiRequest<PersonRecord[]>("/api/people/list", { method: "POST", body: input.data ?? {} });

export const createPersonFn = (input: { data: PersonInput }) =>
  apiRequest<PeopleResult>("/api/people/create", { method: "POST", body: input.data });

export const updatePersonFn = (input: {
  data: { id: string; churchId?: string | undefined | null; changes: PersonChange };
}) => apiRequest<PeopleResult>("/api/people/update", { method: "POST", body: input.data });

export const deletePersonFn = (input: {
  data: { id: string; churchId?: string | undefined | null };
}) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/people/delete", {
    method: "POST",
    body: input.data,
  });
