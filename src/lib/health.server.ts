import { sql } from "drizzle-orm";

// Server-only health check for the CCOS API.
// Kept apart from health.functions.ts so both the TanStack server function
// and the Hono app can call the same logic without importing each other.
export interface HealthStatus {
  status: "ok" | "degraded";
  service: "ccos-api";
  database: "connected" | "unavailable";
  timestamp: string;
  version: string;
}

// Reports the API is up and whether the database answers.
// A database outage is reported as "degraded", never as a crash.
export async function checkHealth(): Promise<HealthStatus> {
  let database: HealthStatus["database"] = "unavailable";
  try {
    const { getDb } = await import("./db.server");
    await (await getDb()).run(sql`select 1`);
    database = "connected";
  } catch (err) {
    console.error("Health check: database unavailable:", err);
  }

  return {
    status: database === "connected" ? "ok" : "degraded",
    service: "ccos-api",
    database,
    timestamp: new Date().toISOString(),
    version: "0.1.0",
  };
}
