// Error reporting, with no hard dependency on a monitoring account.
//
// Sentry is in the architecture, but a missing DSN must never be why a request
// fails. So this posts the same event shape Sentry expects when a DSN is set, and
// does nothing at all when it is not - the console line the caller already writes
// stays the record.
//
// The envelope protocol is used because the older store endpoint is deprecated;
// one POST, three lines of JSON, no SDK in the worker bundle.

const DSN = () => (process.env["SENTRY_DSN"] ?? "").trim();

/**
 * A reporter installed by a host that brings its own SDK.
 *
 * The worker entry wraps every request in the Sentry Cloudflare SDK, which already
 * knows the request's scope. When it has registered a reporter, this module hands
 * the error to it; otherwise the envelope POST below is still the whole story, so
 * the website bundle stays free of the SDK.
 */
type Reporter = (error: unknown, context: ErrorContext) => Promise<boolean>;

let registered: Reporter | null = null;

/** Called once by the worker entry. */
export function registerSentryReporter(reporter: Reporter): void {
  registered = reporter;
}

/** Whether an error would actually be reported somewhere. */
export function monitoringConfigured(): boolean {
  return registered !== null || DSN() !== "";
}

type ParsedDsn = { url: string; key: string; projectId: string };

/** Pull the pieces out of a DSN like `https://key@o1.ingest.sentry.io/2`. */
function parseDsn(dsn: string): ParsedDsn | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+/, "");
    if (!url.username || !projectId) return null;
    return { url: `${url.protocol}//${url.host}`, key: url.username, projectId };
  } catch {
    return null;
  }
}

export type ErrorContext = Record<string, string | number | boolean | undefined | null>;

/**
 * Report one error.
 *
 * Never throws and never waits long: a monitoring service that is slow must not
 * make the request that failed slower.
 */
export async function reportError(error: unknown, context: ErrorContext = {}): Promise<boolean> {
  // The SDK reporter is asked first and needs no DSN check of its own: with no
  // DSN the SDK was never initialised, so it has nothing to send.
  if (registered) return registered(error, context);
  const dsn = DSN();
  if (!dsn) return false;
  const parsed = parseDsn(dsn);
  if (!parsed) {
    console.error("SENTRY_DSN is set but does not look like a DSN, so nothing was reported.");
    return false;
  }

  const eventId = crypto.randomUUID().replace(/-/g, "");
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  const stack = error instanceof Error ? (error.stack ?? "") : "";

  const event = {
    event_id: eventId,
    timestamp: new Date().toISOString(),
    platform: "javascript",
    level: "error",
    logger: "ccos-api",
    message: { formatted: message },
    exception: { values: [{ type: error instanceof Error ? error.name : "Error", value: message }] },
    extra: { ...context, stack },
    tags: { service: "ccos-api" },
  };

  const body = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event", content_type: "application/json" }),
    JSON.stringify(event),
  ].join("\n");

  try {
    const response = await fetch(`${parsed.url}/api/${parsed.projectId}/envelope/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=ccos-api, sentry_key=${parsed.key}`,
      },
      body,
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    // Reporting the reporter failing would be noise, not information.
    return false;
  }
}
