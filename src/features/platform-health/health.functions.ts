import { apiRequest } from "@/lib/api-client";

// Client-callable call for the console's Health section.
//
// Refused without a platform staff session, which is a cookie separate from a
// church sign-in - infrastructure state is a platform question.

export type ServiceState = "ok" | "degraded" | "off" | "unknown";

export type ServiceReport = {
  service: string;
  state: ServiceState;
  detail: string;
};

export type HealthPayload = {
  checkedAt: string;
  status: string;
  version: string;
  yourReach: string;
  services: ServiceReport[];
  messages: { queued: number; failed: number; sent: number; skipped: number } | null;
  jobs: {
    job: string;
    status: string;
    detail: string | null;
    startedAt: string;
    durationMs: number | null;
  }[];
};

export const loadPlatformHealthFn = () =>
  apiRequest<HealthPayload>("/api/platform/health", { method: "POST", body: {} });
