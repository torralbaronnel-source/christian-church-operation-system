import { apiRequest } from "@/lib/api-client";

// Client-callable functions for the baseline role seed, travelling to
// `ccos-api`. Both ask for the console sign-in on the server, because they write
// to a church's role table.

type ChurchRef = { churchId: string };

export const provisionDefaultRolesFn = (input: { data: ChurchRef }) =>
  apiRequest<unknown>("/api/roles/provision", { method: "POST", body: input.data });

export const missingDefaultRolesFn = (input: { data: ChurchRef }) =>
  apiRequest<string[]>("/api/roles/missing", { method: "POST", body: input.data });
