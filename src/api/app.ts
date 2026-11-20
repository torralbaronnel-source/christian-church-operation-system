import { Hono } from "hono";
import { checkHealth } from "@/lib/health.server";
import { accessApi } from "./access.server";
import { authApi } from "./auth.server";
import { guardApi } from "./guards.server";

// The CCOS API: one modular Hono app that owns all REST endpoints.
// TanStack Start routes hand their requests here, so business logic lives
// in a single place (see the approved architecture: Hono → Drizzle → Turso).
export const apiApp = new Hono().basePath("/api");
apiApp.route("/churches", accessApi);
apiApp.route("/auth", authApi);
apiApp.route("/guards", guardApi);

// GET /api/health — reports the API and database status.
apiApp.get("/health", async (c) => {
  const health = await checkHealth();
  return c.json(health, health.status === "ok" ? 200 : 503);
});

export default apiApp;
