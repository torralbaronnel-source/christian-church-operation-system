import { apiRequest } from "@/lib/api-client";
import type { PlatformStaff } from "./platform-access";

// The console sign-in state, read from `ccos-api`.
// Same exported type and function name as before, so `/dev` needed no edit: the
// worker decides who is signed in from the console cookie.
export type DevAccessState = {
  enforced: boolean;
  authenticated: boolean;
  staff: PlatformStaff | null;
};

export const getDevAccess = (input?: { data?: Record<string, never> }) =>
  apiRequest<DevAccessState>("/api/platform/access", { method: "GET" });
