import { Hono } from "hono";
import { checkHealth } from "@/lib/health.server";

// The CCOS API: one modular Hono app that owns all REST endpoints.
// TanStack Start routes hand their requests here, so business logic lives
// in a single place (see the approved architecture: Hono → Drizzle → Turso).
export const apiApp = new Hono().basePath("/api");

// GET /api/health — reports the API and database status.
apiApp.get("/health", async (c) => {
  const health = await checkHealth();
  return c.json(health, health.status === "ok" ? 200 : 503);
});

export default apiApp;
