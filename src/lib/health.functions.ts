import { createServerFn } from "@tanstack/react-start";
import { checkHealth, type HealthStatus } from "./health.server";

export type { HealthStatus };

// Health check: reports the API is up and whether the database answers.
// The real work lives in health.server.ts, shared with the Hono app.
export const getHealth = createServerFn({ method: "GET" }).handler(
  async (): Promise<HealthStatus> => checkHealth(),
);
