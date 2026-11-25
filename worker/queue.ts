// The queue consumer: the part that does the work after the request has gone.
//
// One message is one small instruction, never a copy of the work itself - a
// notification message carries a job id, not the email, so a retry re-reads the
// row and sends the words that are actually stored.
//
// Nothing is swallowed: a message that cannot be handled is either retried (a
// temporary problem) or recorded as skipped with the reason (a thing this
// platform does not do yet), so a queue never becomes a place work disappears.

import { bindQueue } from "../src/lib/queue.server";
import { bindBucket, deleteObject, type ObjectBucket } from "../src/lib/storage.server";
import { isQueueMessage } from "../src/lib/notifications-directory";
import { deliverNotification } from "../src/lib/notifications.server";
import { recordJobRun } from "../src/lib/job-runs.server";

/** The slice of a Cloudflare message this handler uses. */
type Message = {
  id: string;
  body: unknown;
  attempts?: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
};

export type MessageBatch = {
  queue: string;
  messages: Message[];
};

type QueueEnv = {
  FILES?: ObjectBucket | undefined;
  NOTIFICATIONS?: { send(message: unknown): Promise<void> } | undefined;
};

/** Forty seconds: long enough for a provider hiccup, short enough to stay useful. */
const RETRY_DELAY_SECONDS = 40;

export async function handleQueue(batch: MessageBatch, env: QueueEnv): Promise<void> {
  // Both bindings are fixed for the isolate, so this is a cheap assignment.
  bindBucket(env.FILES ?? null);
  bindQueue(env.NOTIFICATIONS ?? null);

  for (const message of batch.messages) {
    const body = message.body;
    if (!isQueueMessage(body)) {
      // A message this code does not understand will never improve by retrying.
      console.warn(`Queue message ${message.id} is not a known job; acknowledged and dropped.`);
      message.ack();
      continue;
    }

    try {
      if (body.type === "notification") {
        const result = await deliverNotification(body.id);
        if (result.ok) {
          message.ack();
        } else {
          message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
        }
        continue;
      }

      if (body.type === "media") {
        if (body.action === "purge") {
          // A stored file was erased from the database; the object goes with it.
          await deleteObject(body.key);
        }
        await recordJobRun({
          job: "media",
          status: "ok",
          detail: `${body.action} ${body.key}`,
          startedAt: new Date().toISOString(),
        });
        message.ack();
        continue;
      }

      // Reports are declared in the architecture but not generated yet. Recording
      // that plainly is better than a silent success that produced nothing.
      await recordJobRun({
        job: "report",
        status: "skipped",
        detail: "Report generation is not built yet, so nothing was produced.",
        startedAt: new Date().toISOString(),
      });
      message.ack();
    } catch (error) {
      console.error(`Queue message ${message.id} failed:`, error);
      message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
    }
  }
}
