// One-off backfill: copy the three evidence tables from Database 1 (system of
// record) to Database 2 (activity store). Idempotent — INSERT OR IGNORE plus a
// id-ordered batch means a re-run copies 0 rows.
//
// Usage: node scripts/backfill-activity.mjs [--dry-run]
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

function env(name) {
  const text = readFileSync(".env.txt", "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is missing from .env.txt`);
  return line.slice(name.length + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
}

const dryRun = process.argv.includes("--dry-run");

const primary = createClient({
  url: env("TURSO_DATABASE_URL"),
  authToken: env("TURSO_AUTH_TOKEN"),
});
const activity = createClient({
  url: env("TURSO2_DATABASE_URL"),
  authToken: env("TURSO2_AUTH_TOKEN"),
});

const TABLES = ["audit_logs", "qr_scan_logs", "data_access_logs"];
const BATCH = 500;

async function count(client, table) {
  const result = await client.execute(`SELECT count(*) AS n FROM ${table}`);
  return Number(result.rows[0]?.n ?? 0);
}

async function columns(client, table) {
  const result = await client.execute(`PRAGMA table_info(${table})`);
  return result.rows.map((row) => String(row.name));
}

async function copyTable(table) {
  const sourceCols = await columns(primary, table);
  const targetCols = await columns(activity, table);
  const shared = sourceCols.filter((name) => targetCols.includes(name));
  if (!shared.includes("id")) throw new Error(`${table}: the two tables share no id column`);

  const select = `SELECT ${shared.join(", ")} FROM ${table} WHERE id > ? ORDER BY id LIMIT ${BATCH}`;
  let lastId = "";
  let copied = 0;

  for (;;) {
    const rows = (await primary.execute({ sql: select, args: [lastId] })).rows;
    if (rows.length === 0) break;

    // INSERT OR IGNORE keeps the backfill idempotent: a row already on
    // Database 2 wins and the copy simply moves on.
    const values = rows
      .map((row) => `(${shared.map(() => "?").join(", ")})`)
      .join(", ");
    const sql = `INSERT OR IGNORE INTO ${table} (${shared.join(", ")}) VALUES ${values}`;
    const args = rows.flatMap((row) => shared.map((name) => row[name] ?? null));

    if (!dryRun) await activity.execute({ sql, args });

    copied += rows.length;
    lastId = String(rows[rows.length - 1].id);
    if (rows.length < BATCH) break;
  }

  return copied;
}

let ok = true;
for (const table of TABLES) {
  const before = await count(activity, table);
  const copied = await copyTable(table);
  const after = await count(activity, table);
  const source = await count(primary, table);
  const matched = after >= source;
  if (!matched) ok = false;
  console.log(
    `${table}: ${source} on database 1, ${before} -> ${after} on database 2 ` +
      `(${copied} row(s) ${dryRun ? "would be" : ""} copied) ${matched ? "MATCH" : "MISMATCH"}`,
  );
}

console.log(ok ? "backfill complete: every table matches" : "backfill INCOMPLETE: see MISMATCH above");
if (!ok) process.exitCode = 1;
