import { apiRequest } from "@/lib/api-client";

// Console calls for the login registry: one email address is one login, and the
// console asks before it creates anything that points a church at an account.

/** What this address already opens: a pre-flight for the creation forms. */
export const checkLoginFn = (input: { data: { email: string } }) =>
  apiRequest<{
    email: string;
    verdict: "new" | "link" | "refuse";
    workosUserId: string | null;
    churches: string[];
    willInvite: boolean;
    /** One sentence saying exactly what happens next, printed as-is. */
    preview: string;
    /** How many logins this address already points at (>1 means repair first). */
    duplicates: number;
    /** True when this address also signs in to the platform console. */
    platformUser: boolean;
  }>("/api/platform/logins/check", { method: "POST", body: input.data });

/** Every address pointing at more than one account: the repair queue. */
export type LoginRow = {
  email: string;
  workosUserIds: string[];
  churches: string[];
  platform: boolean;
  rows: number;
  duplicate: boolean;
};

export const duplicateLoginsFn = () =>
  apiRequest<{ duplicates: LoginRow[]; all: LoginRow[] }>("/api/platform/logins/duplicates", {
    method: "POST",
    body: {},
  });

/** Point one address at a single login, keeping every church's access. */
export const repairLoginFn = (input: { data: { email: string; keepWorkosUserId: string } }) =>
  apiRequest<{ ok: boolean; changed?: number; error?: string }>("/api/platform/logins/repair", {
    method: "POST",
    body: input.data,
  });
