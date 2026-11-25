// The one handle on a Cloudflare Queue.
//
// The binding is not always there: the app runs inside TanStack Start during
// development, and a queue only exists once it is created in the account. So the
// binding is optional on purpose - a missing queue is never an error, it just
// means the work is done in the request instead of behind it. That keeps local
// work and the first deploy working with no extra setup.

import type { QueueMessage } from "./notifications-directory";

/** The slice of a Cloudflare Queue producer this code needs. */
export type QueueBinding = {
  send(message: unknown): Promise<void>;
};

let binding: QueueBinding | null = null;

/** Called once per request from the worker entry, after reading `env`. */
export function bindQueue(next: QueueBinding | null): void {
  binding = next;
}

/** Whether work can be handed to a queue rather than done inline. */
export function queueAvailable(): boolean {
  return binding !== null;
}

/**
 * Hand one message to the queue.
 *
 * Returns false when there is no queue or the send failed, and the caller then
 * does the work itself. Reporting the failure rather than throwing is what keeps
 * a queue outage from turning into a failed password change.
 */
export async function enqueue(message: QueueMessage): Promise<boolean> {
  if (!binding) return false;
  try {
    await binding.send(message);
    return true;
  } catch (error) {
    console.error("Queue send failed:", error);
    return false;
  }
}
