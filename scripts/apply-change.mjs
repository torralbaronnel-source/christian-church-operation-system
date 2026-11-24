// One-off: apply a db/changes/*.sql file to Turso, tolerating statements
// SQLite refuses because they are already applied (ALTER TABLE ADD COLUMN
// cannot be written re-runnably). Usage: node scripts/apply-change.mjs <file>
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

function env(name) {
  const text = readFileSync(".env.txt", "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is missing from .env.txt`);
  return line.slice(name.length + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
}

const file = process.argv[2];
if (!file) throw new Error("Name the .sql file to apply.");

const client = createClient({
  url: env("TURSO_DATABASE_URL"),
  authToken: env("TURSO_AUTH_TOKEN"),
});

const sql = readFileSync(file, "utf8");
// Comments are removed before splitting, because a comment may contain a
// semicolon ("the ledger already balances; what is missing…") and would
// otherwise leave half a sentence behind as if it were SQL.
const withoutComments = sql
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");
const statements = withoutComments
  .split(";")
  .map((part) => part.trim())
  .filter(Boolean);

let applied = 0;
let skipped = 0;
for (const statement of statements) {
  try {
    await client.execute(statement);
    applied += 1;
  } catch (error) {
    const message = String(error?.message ?? error);
    if (/already exists|duplicate column/i.test(message)) {
      skipped += 1;
      continue;
    }
    console.error("FAILED:", statement.slice(0, 120));
    throw error;
  }
}

console.log(`${file}: ${applied} statement(s) applied, ${skipped} already in place.`);
