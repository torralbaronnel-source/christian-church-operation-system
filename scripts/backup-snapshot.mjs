// Logical snapshot of the CCOS database, encrypted before it touches the disk.
//
// The plan in the privacy suite (RA 10173 s.11) wants a daily copy that can be
// restored, kept somewhere the live database is not. This script does the part
// that can be done honestly from a laptop:
//
//   1. read every table out of Turso through the same client the API uses,
//   2. pack it into one JSON document,
//   3. gzip it,
//   4. encrypt it with AES-256-GCM, and
//   5. write it as backups/ccos-<date>.json.gz.enc
//
// It refuses to write anything when the key is missing, because a snapshot
// nobody can decrypt is just a large file. `--key` prints a fresh key once;
// keep it in a password manager AND in .env.txt, never in git.
//
// Usage:
//   node scripts/backup-snapshot.mjs --key                 (print a new key)
//   node scripts/backup-snapshot.mjs                       (write today's snapshot)
//   node scripts/backup-snapshot.mjs --verify <file>       (prove a file opens)
//   node scripts/backup-snapshot.mjs --out <dir> --url <libsql url>
//
// Schedule it with Windows Task Scheduler (daily, 03:00) or cron, then move the
// file off this machine. Uploading to the R2 cold bucket needs an S3 key pair,
// which this script deliberately does not invent.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";

/** Read one value from the environment, else from .env.txt, as the other scripts do. */
function env(name, required = true) {
  const fromShell = process.env[name];
  if (fromShell) return fromShell;
  let text = "";
  try {
    text = readFileSync(".env.txt", "utf8");
  } catch {
    if (required) throw new Error(".env.txt is missing, so the database address is unknown.");
    return undefined;
  }
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  if (!line) {
    if (required) throw new Error(`${name} is missing from .env.txt`);
    return undefined;
  }
  return line.slice(name.length + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
}

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function flag(name) {
  return process.argv.includes(`--${name}`);
}

/** A 32-byte key, printed once and never written next to the data it protects. */
if (flag("key")) {
  console.log(`BACKUP_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`);
  console.log("Store this in your password manager and in .env.txt. Without it a snapshot cannot be read.");
  process.exit(0);
}

/** The key must be 32 bytes: base64 or hex, whichever was pasted. */
function readKey() {
  const raw = env("BACKUP_ENCRYPTION_KEY", false);
  if (!raw) {
    throw new Error(
      "BACKUP_ENCRYPTION_KEY is not set. Run `node scripts/backup-snapshot.mjs --key`, save the line, and try again.",
    );
  }
  const bytes = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (bytes.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters).");
  return bytes;
}

/** Every table the database actually has, so a new table is never skipped. */
async function dumpTables(client) {
  const listed = await client.execute(
    "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
  );
  const tables = {};
  const counts = {};
  for (const row of listed.rows) {
    const name = String(row.name);
    const result = await client.execute(`select * from "${name.replace(/"/g, '""')}"`);
    tables[name] = result.rows.map((entry) => ({ ...entry }));
    counts[name] = result.rows.length;
  }
  return { tables, counts };
}

if (flag("verify")) {
  const file = process.argv[process.argv.indexOf("--verify") + 1];
  if (!file || !existsSync(file)) throw new Error("Name a snapshot file that exists.");
  const key = readKey();
  const packed = readFileSync(file);
  const iv = packed.subarray(0, 12);
  const tag = packed.subarray(12, 28);
  const body = packed.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = gunzipSync(Buffer.concat([decipher.update(body), decipher.final()]));
  const snapshot = JSON.parse(plain.toString("utf8"));
  const empty = Object.entries(snapshot.tables).filter(([, rows]) => rows.length === 0).length;
  console.log(`OK  ${file}`);
  console.log(`taken  ${snapshot.takenAt}`);
  console.log(`tables ${Object.keys(snapshot.tables).length} (${empty} empty)`);
  console.log(`rows   ${Object.values(snapshot.tables).reduce((sum, rows) => sum + rows.length, 0)}`);
  process.exit(0);
}

const url = arg("url") ?? env("TURSO_DATABASE_URL");
const authToken = arg("url") ? undefined : env("TURSO_AUTH_TOKEN", false);
const key = readKey();
const outDir = arg("out") ?? "backups";

const client = createClient(authToken ? { url, authToken } : { url });
const { tables, counts } = await dumpTables(client);

const takenAt = new Date().toISOString();
const snapshot = { takenAt, source: url.replace(/\/\/.*@/, "//***@"), version: 1, tables };
const plain = gzipSync(Buffer.from(JSON.stringify(snapshot), "utf8"));

const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
const body = Buffer.concat([cipher.update(plain), cipher.final()]);
const packed = Buffer.concat([iv, cipher.getAuthTag(), body]);

mkdirSync(outDir, { recursive: true });
const stamp = takenAt.slice(0, 10);
const file = join(outDir, `ccos-${stamp}.json.gz.enc`);
writeFileSync(file, packed);
writeFileSync(
  join(outDir, `ccos-${stamp}.meta.json`),
  `${JSON.stringify({ takenAt, tables: counts, plainBytes: plain.length, packedBytes: packed.length }, null, 2)}\n`,
);

const rows = Object.values(counts).reduce((sum, n) => sum + n, 0);
console.log(`Wrote ${file}`);
console.log(`${Object.keys(counts).length} tables, ${rows} rows, ${packed.length} bytes encrypted.`);
console.log("Move it off this machine. It is unreadable without BACKUP_ENCRYPTION_KEY.");
