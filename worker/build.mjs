// Builds worker/dist/api.js, and uploads its source map to Sentry.
//
// The bundle is not minified, so local traces already read well; the source map
// is what gives a production trace the original `src/` line under each frame.
// The upload also stamps a debug id into `api.js`, which is why it must run
// BEFORE the file is uploaded to Cloudflare - the served bundle and the map
// have to be the same bytes.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

execFileSync(
  npx,
  [
    "--no-install", "esbuild", "worker/api-entry.ts",
    "--bundle", "--format=esm", "--platform=node", "--target=es2022",
    "--conditions=browser",
    "--alias:@libsql/client=@libsql/client/web",
    "--alias:@tanstack/react-start/server=./worker/runtime-shim.ts",
    "--external:node:*",
    "--sourcemap=external",
    "--sources-content=true",
    "--outfile=worker/dist/api.js",
  ],
  // Windows refuses to spawn a .cmd shim directly (EINVAL), so the shell runs
  // the command there. Every argument is a fixed literal, so nothing is injected.
  { stdio: "inherit", shell: process.platform === "win32" },
);

/** The DSN, so the uploader knows which project the map belongs to. */
function dsn() {
  if (process.env["SENTRY_DSN"]) return String(process.env["SENTRY_DSN"]).trim();
  if (!existsSync(".env.txt")) return "";
  const line = readFileSync(".env.txt", "utf8")
    .split(/\r?\n/)
    .find((row) => /^\s*SENTRY_DSN\s*=/.test(row));
  return line ? line.slice(line.indexOf("=") + 1).trim() : "";
}

// A monitoring upload must never block shipping the API: without it the deploy
// still works and traces stay unreadable, which is a worse trace, not a broken
// product.
try {
  const dsnValue = dsn();
  if (!dsnValue) throw new Error("no SENTRY_DSN set");
  const sentryBin = process.platform === "win32" ? "sentry.cmd" : "sentry";
  try {
    execFileSync(
      sentryBin,
      ["sourcemap", "upload", "worker/dist", "--url-prefix", "~/"],
      {
        stdio: "inherit",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          SENTRY_ORG: "church-operations-system",
          SENTRY_PROJECT: "ccos-api-workers",
          SENTRY_DSN: dsnValue,
        },
      },
    );
  } catch {
    // A `.cmd` shim over a path with spaces is what Windows refuses here; the
    // installed binary is called directly when the shim cannot be spawned.
    execFileSync(
      `${process.env["USERPROFILE"] ?? ""}\\.local\\bin\\sentry.exe`,
      ["sourcemap", "upload", "worker/dist", "--url-prefix", "~/"],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          SENTRY_ORG: "church-operations-system",
          SENTRY_PROJECT: "ccos-api-workers",
          SENTRY_DSN: dsnValue,
        },
      },
    );
  }
} catch (error) {
  console.warn(`Source map upload skipped: ${error instanceof Error ? error.message : error}`);
}
