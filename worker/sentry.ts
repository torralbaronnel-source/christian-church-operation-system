// Sentry for the `ccos-api` worker.
//
// The SDK lives here, in the worker entry only: the API app is also served
// in-process by the TanStack routes, and pulling a monitoring SDK into that
// bundle would cost the website weight it does not need. The app reports its
// errors through `reportError`, which prefers this reporter when the worker has
// registered one and falls back to its own envelope POST otherwise.
//
// A missing DSN must never be the reason a request fails, so `sentryOptions`
// returns `undefined` and the SDK stays switched off.
import { withSentry, captureException, flush } from "@sentry/cloudflare";
import { registerSentryReporter, type ErrorContext } from "../src/lib/monitoring.server";

type WorkerEnv = Record<string, unknown>;

/** The DSN the worker was deployed with, or an empty string. */
function dsnOf(env: WorkerEnv): string {
  return String(env["SENTRY_DSN"] ?? process.env["SENTRY_DSN"] ?? "").trim();
}

/** Options for one request, or `undefined` when no DSN is set. */
export function sentryOptions(env: WorkerEnv) {
  const dsn = dsnOf(env);
  if (!dsn) return undefined;

  const environment = String(env["SENTRY_ENVIRONMENT"] ?? "").trim() || "production";
  const release = String(env["SENTRY_RELEASE"] ?? "").trim();

  return {
    dsn,
    environment,
    ...(release ? { release } : {}),
    // Errors are always captured. Traces are sampled: this worker answers a
    // whole church portal, and every request traced at full rate would spend the
    // free plan's span quota in a day of ordinary use.
    tracesSampleRate: 0.2,
    // Structured logs from `console` calls land beside the errors they explain.
    enableLogs: true,
    // Church records are personal data: no IP addresses or cookies by default.
    sendDefaultPii: false,
  };
}

/**
 * Report an error through the SDK.
 *
 * Called by the app's own `reportError`, so a handler that caught an exception
 * still reaches Sentry with the scope `withSentry` set up for that request.
 * Never throws and never waits long.
 */
export async function reportWithSdk(error: unknown, context: ErrorContext): Promise<boolean> {
  try {
    const eventId = captureException(error, { extra: { ...context } });
    // The worker's isolate is torn down when the request ends, so waiting here is
    // what actually delivers the event. It is bounded, so a slow Sentry can never
    // hold a reply for long.
    const flushed = await flush(3000);
    if (!flushed) console.warn(`Sentry did not confirm delivery for event ${eventId ?? "none"}.`);
    return true;
  } catch (caught) {
    console.error("Sentry reporter failed:", caught);
    return false;
  }
}

/** Wrap the worker so every request runs inside the SDK's scope. */
export function instrumentWorker<T extends object>(handler: T): T {
  registerSentryReporter(reportWithSdk);
  return withSentry((env) => sentryOptions(env as WorkerEnv), handler as never) as T;
}
