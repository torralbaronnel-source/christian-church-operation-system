import { Hono } from "hono";
import { checkHealth } from "@/lib/health.server";
import { accessApi } from "./access.server";
import { platformAuthApi } from "./platform-auth.server";
import { authApi } from "./auth.server";
import { guardApi } from "./guards.server";

// The CCOS API: one modular Hono app that owns all REST endpoints.
// TanStack Start routes hand their requests here, so business logic lives
// in a single place (see the approved architecture: Hono → Drizzle → Turso).
export const apiApp = new Hono().basePath("/api");
apiApp.route("/churches", accessApi);
apiApp.route("/auth", authApi);
apiApp.route("/platform-auth", platformAuthApi);
apiApp.route("/guards", guardApi);

// GET /api/health — reports the API and database status.
apiApp.get("/health", async (c) => {
  const health = await checkHealth();
  return c.json(health, health.status === "ok" ? 200 : 503);
});

// No API route ever leaks an HTML crash page: the client always gets JSON,
// so a failed call shows a readable message instead of a parse error.
apiApp.onError((err, c) => {
  console.error("API error:", err);
  return c.json({ error: err instanceof Error ? err.message : "Internal server error." }, 500);
});
apiApp.notFound((c) => c.json({ error: "Endpoint not found." }, 404));

export default apiApp;
