import { Hono } from "hono";
import { requireDevAccess } from "@/lib/dev-access.server";
import { checkHealth } from "@/lib/health.server";
import { emailConfigured } from "@/lib/email.server";
import { monitoringConfigured } from "@/lib/monitoring.server";
import { queueAvailable } from "@/lib/queue.server";
import { storageConfigured } from "@/lib/storage.server";
import { deliveryCounts } from "@/lib/notifications.server";
import { latestJobRuns } from "@/lib/job-runs.server";
import { describeOrgContext, requestOrgContext } from "@/features/organization/organization-context.server";
import { messageFor, refusalStatus } from "./route-helpers";

// The platform health dashboard's data source.
//
// Every service is reported separately, because "the platform is down" is never
// the useful sentence: mail being off while the database is fine is a different
// morning from the database being down. Each check is caught on its own, so one
// broken dependency still leaves the rest of the picture readable.
//
// Behind a platform staff session: infrastructure state is not for a church's
// portal, and it says nothing about any church's records - only whether the
// plumbing answers.

export const platformHealthApi = new Hono();

platformHealthApi.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  try {
    await requireDevAccess("read");
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
  await next();
  return undefined;
});

export type ServiceState = "ok" | "degraded" | "off" | "unknown";

export type ServiceReport = {
  service: string;
  state: ServiceState;
  detail: string;
};

/** Run one check, turning a throw into a readable state instead of a 500. */
async function check(
  service: string,
  work: () => Promise<{ state: ServiceState; detail: string }>,
): Promise<ServiceReport> {
  try {
    const result = await work();
    return { service, ...result };
  } catch (error) {
    return { service, state: "unknown", detail: messageFor(error) };
  }
}

platformHealthApi.post("/", async (c) => {
  const health = await checkHealth().catch(() => null);

  const services: ServiceReport[] = [
    await check("Database (Turso)", async () => {
      if (!health) return { state: "unknown" as const, detail: "The health check did not answer." };
      return {
        state: health.database === "connected" ? ("ok" as const) : ("degraded" as const),
        detail:
          health.database === "connected"
            ? "Answering queries."
            : "Not answering. Every page that reads data will fail until it does.",
      };
    }),
    await check("File storage (R2)", async () => ({
      state: storageConfigured() ? ("ok" as const) : ("off" as const),
      detail: storageConfigured()
        ? "Configured. Uploads go to the church's own folder."
        : "No storage credentials, so uploads and downloads are off.",
    })),
    await check("Email (Resend)", async () => ({
      state: emailConfigured() ? ("ok" as const) : ("off" as const),
      detail: emailConfigured()
        ? "Key present. Messages are recorded before they are sent."
        : "No key, so nothing can be mailed. Messages stay in the queue as unsent.",
    })),
    await check("Queue (Cloudflare)", async () => ({
      state: queueAvailable() ? ("ok" as const) : ("off" as const),
      detail: queueAvailable()
        ? "Bound. Delivery runs behind the request."
        : "Not bound to this instance, so messages are sent inside the request instead.",
    })),
    await check("Error reporting (Sentry)", async () => ({
      state: monitoringConfigured() ? ("ok" as const) : ("off" as const),
      detail: monitoringConfigured()
        ? "A DSN is set, so failures are reported."
        : "No DSN, so failures are only in the worker log.",
    })),
    await check("Authentication (WorkOS)", async () => ({
      state: health ? ("ok" as const) : ("unknown" as const),
      detail: health
        ? "Sessions are verified on every request."
        : "Could not confirm, because the health check did not answer.",
    })),
  ];

  const messages = await deliveryCounts().catch(() => null);
  const jobs = await latestJobRuns().catch(() => []);
  const scope = await requestOrgContext()
    .then((context) => describeOrgContext(context))
    .catch(() => "Could not be read");

  return c.json({
    checkedAt: new Date().toISOString(),
    status: health?.status ?? "degraded",
    version: health?.version ?? "unknown",
    yourReach: scope,
    services,
    messages,
    jobs: jobs.map((job) => ({
      job: job.job,
      status: job.status,
      detail: job.detail,
      startedAt: job.startedAt,
      durationMs: job.durationMs,
    })),
  });
});
