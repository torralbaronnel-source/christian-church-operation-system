import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

// Server-only Drizzle client bound to the shared Turso connection.
// Never import this from route/component files — call it from *.functions.ts handlers.
let cached: LibSQLDatabase<typeof schema> | undefined;

export async function getDb(): Promise<LibSQLDatabase<typeof schema>> {
  if (cached) return cached;
  const { getTurso } = await import("./turso.server");
  cached = drizzle(getTurso(), { schema });
  return cached;
}
