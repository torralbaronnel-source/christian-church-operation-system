import { apiRequest } from "@/lib/api-client";
import type { GlobalPersonRow } from "./global-registry-directory";

// Console calls for the Global Registry: one screen for every person, every
// church holding them, and the state of the card in their hand.
//
// Every one of these is refused without a platform staff session, and a refusal
// arrives as one sentence the screen shows as-is.

export const listGlobalPeopleFn = (input: {
  data: { query?: string | undefined; filter?: string | undefined };
}) =>
  apiRequest<GlobalPersonRow[]>("/api/platform/identities/people", {
    method: "POST",
    body: input.data,
  });

export const sharedNumbersFn = () =>
  apiRequest<{ number: string; people: number }[]>("/api/platform/identities/numbers", {
    method: "POST",
    body: {},
  });

export const issueGlobalPassFn = (input: { data: { memberId: string } }) =>
  apiRequest<{ ok: boolean; tokenId?: string; payload?: string; error?: string }>(
    "/api/platform/identities/pass/issue",
    { method: "POST", body: input.data },
  );

export const revokeGlobalPassFn = (input: { data: { tokenId: string; reason?: string } }) =>
  apiRequest<{ ok: boolean; error?: string }>("/api/platform/identities/pass/revoke", {
    method: "POST",
    body: input.data,
  });

export const linkGlobalPeopleFn = (input: {
  data: { sourceId: string; targetId: string; reason: string };
}) =>
  apiRequest<{ ok: boolean; reason?: string }>("/api/platform/identities/link", {
    method: "POST",
    body: input.data,
  });

export const unlinkGlobalPersonFn = (input: { data: { sourceId: string } }) =>
  apiRequest<{ ok: boolean; reason?: string }>("/api/platform/identities/unlink", {
    method: "POST",
    body: input.data,
  });
