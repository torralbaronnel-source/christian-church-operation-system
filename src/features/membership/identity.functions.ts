import { apiRequest } from "@/lib/api-client";
import type { IdentityRow } from "./identity-directory";

// Console calls for the identity registry behind permanent member passes.

export type IdentityDetailResult = {
  identityId: string;
  status: string;
  churches: { name: string; memberNo: string }[];
};

export const listIdentitiesFn = (input: {
  data: { query?: string | undefined; filter?: string | undefined };
}) =>
  apiRequest<IdentityRow[]>("/api/platform/identities/list", {
    method: "POST",
    body: input.data,
  });

export const identityDetailFn = (input: { data: { identityId: string } }) =>
  apiRequest<IdentityDetailResult>("/api/platform/identities/detail", {
    method: "POST",
    body: input.data,
  });

export const linkIdentitiesFn = (input: {
  data: { sourceId: string; targetId: string; reason: string };
}) =>
  apiRequest<{ ok: boolean; reason?: string }>("/api/platform/identities/link", {
    method: "POST",
    body: input.data,
  });

export const unlinkIdentityFn = (input: { data: { sourceId: string } }) =>
  apiRequest<{ ok: boolean; reason?: string }>("/api/platform/identities/unlink", {
    method: "POST",
    body: input.data,
  });
