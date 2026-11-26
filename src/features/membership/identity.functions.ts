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
