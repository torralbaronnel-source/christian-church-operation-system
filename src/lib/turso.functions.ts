import { createServerFn } from "@tanstack/react-start";

export interface TursoStatus {
  ok: boolean;
  url: string;
  tables: string[];
  error?: string;
}

// Connectivity check: lists the tables in the connected Turso database.
export const getTursoStatus = createServerFn({ method: "GET" }).handler(async (): Promise<TursoStatus> => {
  const rawUrl = process.env["URL_DATABASE"] ?? "";
  const host = rawUrl.replace(/^(libsql|https?|wss?):\/\//, "").split("/")[0] ?? "";
  try {
    const { getTurso } = await import("./turso.server");
    const rs = await getTurso().execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY name",
    );
    return { ok: true, url: host, tables: rs.rows.map((r) => String(r["name"])) };
  } catch (err) {
    console.error("Turso connection failed:", err);
    return { ok: false, url: host, tables: [], error: "Could not reach the database." };
  }
});
