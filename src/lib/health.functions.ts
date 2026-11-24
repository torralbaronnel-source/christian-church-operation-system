import { apiRequest } from "./api-client";
import type { HealthStatus } from "./health.server";

export type { HealthStatus };

// Health check: the API's own `/api/health` endpoint, read from this browser.
// The work lives in `health.server.ts`, which the `ccos-api` worker runs; the
// app no longer serves this itself, so the answer always describes the API that
// actually handles every other call.
export const getHealth = (): Promise<HealthStatus> => apiRequest<HealthStatus>("/api/health");
