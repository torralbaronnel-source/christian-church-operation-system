// One command to ship the API: bundle the worker (and its source map), upload it,
// bind its secrets.
import { execFileSync } from "node:child_process";

// Bundling lives in build.mjs so the source map is uploaded before the script is,
// which keeps the served bundle and the map the same bytes.
execFileSync(process.execPath, ["worker/build.mjs"], { stdio: "inherit" });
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
