// Uploads worker/dist/api.js as the ccos-api Worker.
import fs from "node:fs";
import { accountId, credential } from "./cf.mjs";
import { ensureNotificationQueue } from "./queues.mjs";

const token = credential();
const account = await accountId(token);
const script = fs.readFileSync("worker/dist/api.js", "utf8");

// The queue must exist before a binding can name it, so it is created first. A
// missing queue must not block a deploy: the API still works with the work done
// inline, so this is reported and skipped rather than thrown.
const bindings = [{ type: "r2_bucket", name: "FILES", bucket_name: "ccos-storage" }];
try {
  const queue = await ensureNotificationQueue();
  bindings.push({ type: "queue", name: "NOTIFICATIONS", queue_name: queue.queue_name });
} catch (error) {
  console.warn(`Queue binding skipped: ${error instanceof Error ? error.message : error}`);
}

const form = new FormData();
form.set(
  "metadata",
  new Blob(
    [
      JSON.stringify({
        main_module: "api.js",
        compatibility_date: "2026-11-24",
        compatibility_flags: ["nodejs_compat"],
        // The bucket is bound directly, so stored files need no key pair.
        bindings,
      }),
    ],
    { type: "application/json" },
  ),
);
form.set("api.js", new Blob([script], { type: "application/javascript+module" }), "api.js");

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/ccos-api`,
  { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: form },
);
const body = await response.json().catch(() => ({}));
if (!body.success) {
  throw new Error(`Upload failed (${response.status}): ${JSON.stringify(body.errors ?? body).slice(0, 400)}`);
}
console.log(`ccos-api deployed (${script.length} bytes)`);
