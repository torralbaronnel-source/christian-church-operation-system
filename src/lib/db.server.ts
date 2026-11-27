import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

// Server-only Drizzle clients. Never import this from route/component files —
// call it from *.functions.ts handlers.

let cached: LibSQLDatabase<typeof schema> | undefined;
let activity: LibSQLDatabase<typeof schema> | undefined;

/** The system of record: identity, membership, money, tenancy. */
export async function getDb(): Promise<LibSQLDatabase<typeof schema>> {
  if (cached) return cached;
  const { getTurso } = await import("./turso.server");
  cached = drizzle(getTurso(), { schema });
  return cached;
}

/**
 * Where append-only evidence goes: the audit trail, the scan trail and the
 * privacy read log.
 *
 * One schema module, two connections — the Drizzle types are identical, so no
 * call site changes shape. When only one database is configured (a test, or a
 * stand-alone deployment) this returns Database 1 and logging behaves exactly
 * as it did before the split.
 *
 * Deliberate rule: this is for logs only. Nothing that decides a permission,
 * a session or a money total may read from here — activity is evidence, never
 * authority.
 */
export async function getActivityDb(): Promise<LibSQLDatabase<typeof schema>> {
  if (activity) return activity;
  const { getActivityTurso } = await import("./turso-activity.server");
  const client = getActivityTurso();
  if (!client) return getDb();
  activity = drizzle(client, { schema });
  return activity;
}

/** Which database the log tables live on, named for the health report. */
export async function activityStoreName(): Promise<"activity" | "primary"> {
  const { activityCredentials } = await import("./turso-activity.server");
  return activityCredentials() ? "activity" : "primary";
}
