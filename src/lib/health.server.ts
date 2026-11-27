import { lt, sql } from "drizzle-orm";

// Server-only health check for the CCOS API.
// Kept apart from health.functions.ts so both the TanStack server function
// and the Hono app can call the same logic without importing each other.
export interface HealthStatus {
  status: "ok" | "degraded";
  service: "ccos-api";
  database: "connected" | "unavailable";
  /** 
   * Where the audit, scan and privacy logs live. Reported separately because the
   * platform runs on two databases: the system of record and the activity store.
   * "primary" means only one database is configured.
   */
  activityStore: "activity" | "primary" | "unavailable";
  timestamp: string;
  version: string;
}

// Reports the API is up and whether the databases answer.
// An outage is reported as "degraded", never as a crash.
export async function checkHealth(): Promise<HealthStatus> {
  let database: HealthStatus["database"] = "unavailable";
  try {
    const { getDb } = await import("./db.server");
    await (await getDb()).run(sql`select 1`);
    database = "connected";
  } catch (err) {
    console.error("Health check: database unavailable:", err);
  }

  let activityStore: HealthStatus["activityStore"] = "unavailable";
  try {
    const { getActivityDb, activityStoreName } = await import("./db.server");
    await (await getActivityDb()).run(sql`select 1`);
    activityStore = await activityStoreName();
  } catch (err) {
    console.error("Health check: activity store unavailable:", err);
  }

  const ok = database === "connected" && activityStore !== "unavailable";

  return {
    status: ok ? "ok" : "degraded",
    service: "ccos-api",
    database,
    activityStore,
    timestamp: new Date().toISOString(),
    version: "0.1.0",
  };
}

/**
 * Delete change-trail rows older than the retention window.
 *
 * Runs on the activity store, where the trail now lives. Batched so one big
 * delete cannot hit a statement or timeout limit, and it reports the count so a
 * run appears in the job log rather than looking like nothing happened.
 */
export async function purgeExpiredAuditLogs(batch = 5000): Promise<number> {
  const { getActivityDb } = await import("./db.server");
  const { auditLogs } = await import("./schema");
  const { auditCutoff } = await import("@/features/audit-log/audit-directory");

  const db = await getActivityDb();
  const cutoff = auditCutoff();
  let removed = 0;

  for (;;) {
    // SQLite only supports DELETE ... LIMIT on builds compiled with it, so the
    // batch is expressed as a subquery — portable and index-backed.
    const result = await db.run(
      sql`delete from ${auditLogs} where ${auditLogs.id} in (
        select ${auditLogs.id} from ${auditLogs}
        where ${auditLogs.createdAt} < ${cutoff}
        limit ${batch}
      )`,
    );
    const affected = result.rowsAffected ?? 0;
    removed += affected;
    if (affected < batch) break;
  }

  return removed;
}
