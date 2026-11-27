import apiApp from "../src/api/app";
import { botRefusal } from "../src/lib/bot-guard.server";
import { bindBucket, getObject, type ObjectBucket } from "../src/lib/storage.server";
import { bindQueue } from "../src/lib/queue.server";
import { runScheduled } from "../src/lib/scheduler.server";
import { runWithRequest } from "@tanstack/react-start/server";
import { handleQueue, type MessageBatch } from "./queue";
import { instrumentWorker } from "./sentry";

// Cloudflare Worker entry for `ccos-api`.
//
// It answers two things on one host, which matters for a church portal:
//   /api/*  -> the Hono app, the same one the app used to serve in-process;
//   anything else -> the church portal's pages, fetched from the published app.
//
// Serving both from the same address is what lets `<church>.coss.life` work
// without adding every church as its own hosting domain: the wildcard DNS
// record sends every church host to this worker, the worker hands back the app,
// and the app reads the address to know which church it is on.
const DEFAULT_APP_ORIGIN = "https://coss.life";

// Uploaded files keep their own host: the wildcard route that gives every church
// its address also covers it, so without this branch a profile photo would be
// answered with the app's pages instead of the picture.
const FILES_HOST_PREFIX = "files.";

/** Hand back one stored file, straight from the bucket. */
async function serveStoredFile(request: Request, url: URL): Promise<Response> {
  const notFound = () =>
    new Response("That file is not in the church's storage.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });

  const key = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (!key || key.endsWith("/")) return notFound();

  let object: Awaited<ReturnType<typeof getObject>>;
  try {
    object = await getObject(key);
  } catch {
    return new Response("The file could not be read just now. Try again shortly.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  if (!object) return notFound();

  const headers = new Headers({
    "content-type": object.contentType,
    // A stored file never changes under its own key, so it can be kept for good.
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  });
  if (object.etag) headers.set("etag", object.etag);

  // A HEAD reply carries the headers but no body.
  return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
}

/** Headers worth passing to the app host; the rest belong to the church's visitor. */
const FORWARDED_HEADERS = ["accept", "accept-language", "user-agent", "if-none-match"];

/** Headers worth handing back; a decoded body must not keep a stale encoding. */
const RETURNED_HEADERS = [
  "content-type",
  "content-language",
  "cache-control",
  "etag",
  "last-modified",
];

/**
 * Fetch a page from the app host, trying once more when the edge-to-origin
 * handshake fails. A single 525 is a momentary connection problem, not a broken
 * portal, and a visitor should not be shown an error page for one.
 */
async function fetchApp(
  appOrigin: string,
  url: URL,
  method: string,
  headers: Headers,
): Promise<Response> {
  const target = `${appOrigin}${url.pathname}${url.search}`;
  const init: RequestInit = { method, headers, redirect: "follow" };
  const first = await fetch(target, init);
  if (first.status < 520 || first.status > 527) return first;
  return fetch(target, init);
}

export default instrumentWorker({
  async fetch(request: Request, env: Record<string, unknown>, ctx: ExecutionContext) {
    const url = new URL(request.url);

    // Turned away before any route is reached: the tools that are here to guess
    // passwords, hunt for open doors or copy the site, and a crawler's name used
    // for something a crawler never does (rules in `src/lib/bot-policy-directory`).
    // None of the work below is worth doing for a scanner, and this is the only
    // place that sees a page request and an API request together.
    const refused = botRefusal(request);
    if (refused) return refused;

    // The bucket is bound to this worker, so uploads and downloads need no key
    // pair and cannot expire. Bindings are fixed for the isolate, so this is a
    // cheap assignment on every request.
    bindBucket((env as { FILES?: ObjectBucket }).FILES ?? null);
    // The same deal for the queue: bound when the account has one, absent
    // otherwise, and the notification service sends inline when it is absent.
    bindQueue((env as { NOTIFICATIONS?: { send(message: unknown): Promise<void> } }).NOTIFICATIONS ?? null);

    if (url.hostname.startsWith(FILES_HOST_PREFIX)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed.", {
          status: 405,
          headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" },
        });
      }
      return serveStoredFile(request, url);
    }

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return runWithRequest(request, () => apiApp.fetch(request, env, ctx));
    }

    const appOrigin = String(env.APP_ORIGIN ?? DEFAULT_APP_ORIGIN).replace(/\/+$/, "");

    // Fetching our own app address from here would loop: the app host answers it.
    if (url.origin === appOrigin) {
      return new Response("This worker serves the API and the church portal, not pages on its own address.", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed.", {
        status: 405,
        headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" },
      });
    }

    const forwarded = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value) forwarded.set(name, value);
    }
    // The app's own host does not recognise a church address, so the church the
    // visitor is on travels in the header the app already reads first. Without
    // it the server renders the plain "enter your church" sign-in form.
    forwarded.set("x-forwarded-host", url.host);
    forwarded.set("x-forwarded-proto", url.protocol.replace(":", ""));

    let upstream: Response;
    try {
      upstream = await fetchApp(appOrigin, url, request.method, forwarded);
    } catch {
      return new Response("The church portal is temporarily unavailable. Try again shortly.", {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const headers = new Headers();
    for (const name of RETURNED_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    // A portal on a church's own address must never be cached as the app's own.
    headers.set("vary", "host");

    return new Response(upstream.body, { status: upstream.status, headers });
  },

  /**
   * Work handed over by a Cloudflare Queue.
   *
   * The request has already been answered by the time this runs, so nothing here
   * may depend on a signed-in caller: the instruction on the message is the whole
   * authority, and every effect is re-read from the database.
   */
  queue: async (batch: MessageBatch, env: Record<string, unknown>) => {
    await handleQueue(batch, env as { FILES?: ObjectBucket; NOTIFICATIONS?: { send(message: unknown): Promise<void> } });
  },

  /**
   * Everything the platform does on a clock, dispatched by expression.
   *
   * The expression is passed through rather than assumed, so the same handler
   * answers all three schedules and the mapping lives in one reviewable place.
   * A failure is already recorded per job, so nothing here throws.
   */
  scheduled: async (event: { cron?: string } | undefined) => {
    try {
      const results = await runScheduled(event?.cron ?? "");
      for (const result of results) {
        console.log(`${result.job}: ${result.ok ? "ok" : "failed"} - ${result.detail}`);
      }
    } catch (error) {
      console.error("Scheduled run failed:", error);
    }
  },
});
