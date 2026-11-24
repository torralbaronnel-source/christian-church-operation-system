import { apiRequest } from "@/lib/api-client";
import type { PastoralNote, PastoralResult } from "./pastoral.server";

// Client-callable functions for Pastoral Care, travelling to `ccos-api`.
// The `view-confidential` and `create` guards still live in pastoral.server.ts,
// so a hidden button cannot read another pastor's notes.

type ChurchRef = { churchId?: string | null | undefined };

export const listPastoralNotesFn = (input?: { data?: ChurchRef }) =>
  apiRequest<PastoralResult<PastoralNote[]>>("/api/pastoral-care/list", {
    method: "POST",
    body: input?.data ?? {},
  });

export const savePastoralNoteFn = (input: {
  data: {
    memberId: string;
    notes: string;
    author?: string | undefined;
    churchId?: string | null | undefined;
  };
}) =>
  apiRequest<PastoralResult<PastoralNote>>("/api/pastoral-care/save", {
    method: "POST",
    body: input.data,
  });
