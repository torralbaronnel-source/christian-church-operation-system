// One command to ship the API: bundle the worker, upload it, bind its secrets.
import { execFileSync } from "node:child_process";

execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "--no-install", "esbuild", "worker/api-entry.ts",
    "--bundle", "--format=esm", "--platform=node", "--target=es2022",
    "--conditions=browser",
    "--alias:@libsql/client=@libsql/client/web",
    "--alias:@tanstack/react-start/server=./worker/runtime-shim.ts",
    "--external:node:*",
    "--outfile=worker/dist/api.js",
  ],
  // Windows refuses to spawn a .cmd shim directly (EINVAL), so the shell runs
  // the command there. Every argument is a fixed literal, so nothing is injected.
  { stdio: "inherit", shell: process.platform === "win32" },
);
execFileSync(process.execPath, ["worker/upload.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["worker/secrets.mjs"], { stdio: "inherit" });

// The consumer can only be attached once the script exists, so it comes last. A
// failure here is reported and does not fail the deploy: the API is already live
// and sends its mail inline, so this is a speed-up, not a dependency.
try {
  execFileSync(process.execPath, ["worker/queues.mjs", "consume"], { stdio: "inherit" });
} catch (error) {
  console.warn(`Queue consumer not attached: ${error instanceof Error ? error.message : error}`);
}
