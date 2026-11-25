// Makes sure the notification queue exists, and that `ccos-api` listens to it.
//
// Both steps are idempotent, so this can run on every deploy: it lists what is
// there and only creates what is missing. The dead-letter queue is created first,
// because a queue that gives up needs somewhere to put the message - without it
// a message that failed every retry is simply thrown away.
import { execFileSync } from "node:child_process";
import { accountId, credential, envSettings } from "./cf.mjs";

const API = "https://api.cloudflare.com/client/v4";
const QUEUE_NAME = "ccos-notifications";
const DLQ_NAME = "ccos-notifications-dlq";
const SCRIPT_NAME = "ccos-api";

async function call(token, path, init = {}) {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok && body.success !== false, status: response.status, body };
}

/**
 * Run wrangler, which signs in with the CLI's own stored login.
 *
 * Two ways in is not redundancy for its own sake: the project token is scoped to
 * the worker and the bucket, so it is refused by the Queues endpoints, while the
 * CLI's login already covers them. Whichever is available is used.
 */
function wrangler(args, options = {}) {
  const account = envSettings().CLOUDFLARE_ACCOUNT_ID;
  const tolerate = options.tolerate ?? [];
  try {
    const output = execFileSync(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["--no-install", "wrangler", ...args],
      {
        encoding: "utf8",
        shell: process.platform === "win32",
        env: { ...process.env, ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}) },
      },
    );
    if (output?.trim()) console.log(output.trim());
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    if (output.trim()) console.log(output.trim());
    // A deploy runs this after the first one, so "it is already there" is the
    // normal answer. That is only tolerated where the caller says so: a queue
    // that exists is what was wanted, a binding that failed is not.
    if (tolerate.some((pattern) => pattern.test(output))) {
      console.log(`wrangler ${args.slice(0, 2).join(" ")}: already in place`);
      return;
    }
    throw error;
  }
}

/**
 * Cloudflare's way of saying the job is already done.
 *
 * 11009 is "that queue name is taken", 11004 is "that queue already has a
 * consumer". Both mean the state asked for is the state it is in, which is
 * exactly what a second deploy should find.
 */
const ALREADY_THERE = [
  /already taken/i,
  /already has a consumer/i,
  /already exist/i,
  /code:\s*11004/i,
  /code:\s*11009/i,
];

/**
 * The consumer settings, spelled the way this wrangler spells them.
 *
 * 10 messages a batch, a 5 second wait to fill one, 3 retries 30 seconds apart:
 * a send that fails is tried again, and only a message that fails every try
 * reaches the dead-letter queue.
 */
const CONSUMER_FLAGS = [
  "--batch-size", "10",
  "--batch-timeout", "5",
  "--message-retries", "3",
  "--retry-delay-secs", "30",
];

/** True when the failure was the token's scope rather than the queue's state. */
function isAuthFailure(status, body) {
  if (status === 401 || status === 403) return true;
  const errors = JSON.stringify(body?.errors ?? []);
  return /authentication error|unauthorized|10000/i.test(errors);
}

async function listQueues(token, account) {
  const result = await call(token, `/accounts/${account}/queues`);
  if (!result.ok) return [];
  return result.body.result ?? [];
}

/** Create a queue when it is missing, and hand back the row either way. */
async function ensureQueue(token, account, queueName) {
  const existing = (await listQueues(token, account)).find((queue) => queue.queue_name === queueName);
  if (existing) return existing;
  const created = await call(token, `/accounts/${account}/queues`, {
    method: "POST",
    body: JSON.stringify({ queue_name: queueName }),
  });
  if (!created.ok) {
    if (!isAuthFailure(created.status, created.body)) throw queueError("create", queueName, created);
    // The token cannot reach the Queues API; the CLI can.
    wrangler(["queues", "create", queueName], { tolerate: ALREADY_THERE });
    console.log(`Queue ${queueName} is in place (through wrangler)`);
    return { queue_name: queueName, queue_id: "" };
  }
  console.log(`Created queue ${queueName}`);
  return created.body.result;
}

function queueError(action, queueName, result) {
  const reason = JSON.stringify(result.body.errors ?? result.body).slice(0, 300);
  return new Error(`Could not ${action} ${queueName} (${result.status}): ${reason}`);
}

/**
 * Point the queue at the worker.
 *
 * `max_retries: 3` then the dead-letter queue, so a message that keeps failing
 * lands somewhere a person can look at instead of being retried forever.
 */
async function ensureConsumer(token, account, queue, dlqName) {
  const listed = await call(token, `/accounts/${account}/queues/${queue.queue_id}/consumers`);
  const consumers = listed.ok ? (listed.body.result ?? []) : [];
  if (consumers.some((consumer) => consumer.script_name === SCRIPT_NAME)) return;

  // An empty queue id means the queue was made through wrangler, so the CLI is
  // the only route to its settings as well.
  if (!queue.queue_id) {
    wrangler([
      "queues", "consumer", "add", queue.queue_name, SCRIPT_NAME,
      ...CONSUMER_FLAGS,
      "--dead-letter-queue", dlqName,
    ], { tolerate: ALREADY_THERE });
    console.log(`${SCRIPT_NAME} listens to ${queue.queue_name} (through wrangler)`);
    return;
  }

  const created = await call(token, `/accounts/${account}/queues/${queue.queue_id}/consumers`, {
    method: "POST",
    body: JSON.stringify({
      type: "worker",
      script_name: SCRIPT_NAME,
      settings: {
        batch_size: 10,
        max_wait_time_ms: 5000,
        max_retries: 3,
        retry_delay: 30,
        dead_letter_queue: dlqName,
      },
    }),
  });
  if (!created.ok) {
    if (!isAuthFailure(created.status, created.body)) {
      throw queueError("attach", queue.queue_name, created);
    }
    wrangler([
      "queues", "consumer", "add", queue.queue_name, SCRIPT_NAME,
      ...CONSUMER_FLAGS,
      "--dead-letter-queue", dlqName,
    ], { tolerate: ALREADY_THERE });
    console.log(`${SCRIPT_NAME} listens to ${queue.queue_name} (through wrangler)`);
    return;
  }
  console.log(`Attached ${SCRIPT_NAME} to ${queue.queue_name}`);
}

/** Create both queues and return the main one. Safe to run more than once. */
export async function ensureNotificationQueue() {
  const token = credential();
  const account = await accountId(token);
  await ensureQueue(token, account, DLQ_NAME);
  return ensureQueue(token, account, QUEUE_NAME);
}

/** Attach the consumer. Runs after the worker exists, since it names the script. */
export async function attachNotificationConsumer() {
  const token = credential();
  const account = await accountId(token);
  const queue = await ensureNotificationQueue();
  await ensureConsumer(token, account, queue, DLQ_NAME);
  return queue;
}

// Run directly when this file is the entry point.
if (process.argv[1]?.endsWith("queues.mjs")) {
  const mode = process.argv[2] === "consume" ? "consume" : "ensure";
  const queue = mode === "consume" ? await attachNotificationConsumer() : await ensureNotificationQueue();
  console.log(`Queue ready: ${queue.queue_name} (${queue.queue_id})`);
}
