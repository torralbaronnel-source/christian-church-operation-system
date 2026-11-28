import { Hono } from "hono";
import { checkHealth } from "@/lib/health.server";
import { brandingApi } from "./branding.server";
import { platformDomain } from "@/lib/platform-domain";
import { accessApi } from "./access.server";
import { platformAuthApi } from "./platform-auth.server";
import { authApi } from "./auth.server";
import { guardApi } from "./guards.server";
import { membershipApi } from "./membership.server";
import { dashboardApi } from "./dashboard.server";
import { householdsApi } from "./households.server";
import { peopleApi } from "./people.server";
import { eventsApi } from "./events.server";
import { certificatesApi } from "./certificates.server";
import { financeApi } from "./finance.server";
import { transfersApi } from "./transfers.server";
import { supportApi } from "./support.server";
import { landingPageApi } from "./landing-page.server";
import { pastoralApi } from "./pastoral-care.server";
import { accountApi, rolesApi } from "./account.server";
import { platformApi } from "./platform.server";
import { platformBrandingApi } from "./platform-branding.server";
import { tenantApi } from "./tenant-lifecycle.server";
import { platformRecordsApi } from "./platform-records.server";
import { platformRequestsApi, publicRequestsApi } from "./portal-requests.server";
import { platformOrganizationApi } from "./organization.server";
import { platformMembershipApi } from "./platform-membership.server";
import { prayerApi, publicPrayerApi } from "./prayer.server";
import { publicEventsApi } from "./public-events.server";
import { publicPassApi } from "./public-pass.server";
import { publicConsentApi } from "./public-consent.server";
import { publicWorkosEventsApi } from "./public-workos-events.server";
import { platformIdentitiesApi } from "./platform-identities.server";
import { platformLoginsApi } from "./platform-logins.server";
import { privacyApi } from "./privacy.server";
import { platformHealthApi } from "./platform-health.server";
import { docsApi } from "./docs.server";
import { inboundEmailApi } from "./inbound-email.server";
import { reportError } from "@/lib/monitoring.server";
import { corsDecision } from "@/lib/api-cors-directory";
import {
  RATE_LIMIT_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  rateLimitClientKey,
  rateLimitRetryAfterSeconds,
  rateLimitRuleFor,
} from "@/lib/rate-limit-directory";
import { takeRateLimit } from "@/lib/rate-limit.server";

// The CCOS API: one modular Hono app that owns all REST endpoints.
// It runs inside the app (TanStack Start routes hand requests here) and as the
// `ccos-api` worker, so business logic lives in a single place
// (see the approved architecture: Hono → Drizzle → Turso).
export const apiApp = new Hono().basePath("/api");

// The app calls this API from another address (both the worker and a church's
// own page on `<slug>.coss.life`), so a reply names the calling site — but only
// one already trusted for writes. Reflecting every origin next to
// `Allow-Credentials: true` would let any page the person visits read their
// church data, so the allowlist lives in `corsDecision` (the same rules
// `sameOrigin` applies to writes). A stranger gets no CORS headers, and the
// browser refuses the reply instead of handing it over.
apiApp.use("*", async (c, next) => {
  const request = c.req.raw;
  const cors = corsDecision(request);
  // Always vary by Origin: the answer now depends on who asked, so a shared
  // cache must never serve one caller's reply to another.
  c.header("Vary", "Origin");
  if (cors.origin) {
    c.header("Access-Control-Allow-Origin", cors.origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-CCOS-Session, X-CCOS-Actor, X-CCOS-Host",
    );
    c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }
  // A preflight from an untrusted site is answered without CORS headers, so the
  // browser stops the real request before it is ever sent.
  if (request.method === "OPTIONS") return c.body(null, 204);
  await next();
  return undefined;
});
// Every request to one of the essential routes is counted against the caller's
// address before the route runs (rules in `@/lib/rate-limit-directory`).
//
// This sits after the CORS middleware on purpose: a refusal has to carry the same
// CORS headers as an answer, or the browser shows a network error instead of the
// sentence. A preflight never counts — the middleware above has already answered
// it. Requests to any other route leave here untouched and pay only a path match.
apiApp.use("*", async (c, next) => {
  const request = c.req.raw;
  const rule = rateLimitRuleFor(request.method, new URL(request.url).pathname);
  if (!rule) return next();
  const client = rateLimitClientKey((name) => c.req.header(name));
  // Nobody to count against: no address header at all. See the note on
  // `rateLimitClientKey` — a shared bucket here would refuse real people.
  if (!client) return next();
  const decision = await takeRateLimit(rule, client);
  if (decision.allowed) return next();
  if ("unavailable" in decision) {
    // Fail closed, and say the real reason. These routes are the ones worth
    // refusing when the counter cannot be trusted.
    return c.json({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, 503);
  }
  c.header("Retry-After", String(rateLimitRetryAfterSeconds(rule)));
  return c.json({ error: RATE_LIMIT_MESSAGE }, 429);
});
apiApp.route("/churches", accessApi);
apiApp.route("/auth", authApi);
apiApp.route("/platform-auth", platformAuthApi);
apiApp.route("/guards", guardApi);
apiApp.route("/branding", brandingApi);
// The public application form on the platform website. The only endpoint here a
// stranger may call, and it answers with nothing but its own confirmation.
apiApp.route("/public", publicRequestsApi);
// Prayer needs sent from a church's own website, by somebody with no account.
apiApp.route("/public/churches", publicPrayerApi);
// The calendar a church's public website shows: dates, times and places only,
// never who attended. Mounted before the prayer routes' siblings so the two
// public lists stay separately mounted.
apiApp.route("/public/churches", publicEventsApi);
// What a permanent pass opens: a public page that says whose pass it is, and
// nothing more. It is here rather than under `/membership` because the person
// holding the card has no account, and it reveals no contact details.
apiApp.route("/public/pass", publicPassApi);
// A visitor's cookie choice. Public by necessity: the person answering a banner
// on a public page has no account. It stores a random browser key and the
// choice, never an IP address or a user agent.
apiApp.route("/public/consent", publicConsentApi);
// Where the identity provider reports a changed or deleted login. Public because
// the caller is a machine, proved by its signature rather than a cookie. It may
// close a door or move an address; it can never open one.
apiApp.route("/public/workos-events", publicWorkosEventsApi);
apiApp.route("/membership", membershipApi);
apiApp.route("/dashboard", dashboardApi);
apiApp.route("/households", householdsApi);
apiApp.route("/people", peopleApi);
apiApp.route("/events", eventsApi);
apiApp.route("/certificates", certificatesApi);
apiApp.route("/finance", financeApi);
apiApp.route("/transfers", transfersApi);
apiApp.route("/support", supportApi);
apiApp.route("/landing-page", landingPageApi);
apiApp.route("/pastoral-care", pastoralApi);
apiApp.route("/prayer", prayerApi);
apiApp.route("/privacy", privacyApi);
apiApp.route("/account", accountApi);
apiApp.route("/roles", rolesApi);
apiApp.route("/platform/branding", platformBrandingApi);
apiApp.route("/platform/tenants", tenantApi);
// The Platform Owner's record eraser: one person's attendance, milestones or
// prayer needs, deleted on request. Owner only, always audited.
apiApp.route("/platform/records", platformRecordsApi);
// Registered before `/platform` so the review routes are matched first.
apiApp.route("/platform/portal-requests", platformRequestsApi);
// Region → District → Church and the relationships between churches.
apiApp.route("/platform/organization", platformOrganizationApi);
// The central membership registry: one person, several church affiliations.
apiApp.route("/platform/membership", platformMembershipApi);
// The identity registry behind permanent passes: who a card belongs to, and
// whether the card still works. Console only - one person may belong to several
// churches, so no single church portal may see this list.
apiApp.route("/platform/identities", platformIdentitiesApi);
// One email address = one login. The console asks this before it creates a church
// or an admin, and repairs an address that already points at two accounts.
apiApp.route("/platform/logins", platformLoginsApi);
// Service health for the console. Mounted before `/platform` so it is matched first.
apiApp.route("/platform/health", platformHealthApi);
apiApp.route("/docs", docsApi);
// Mail arriving at support@coss.life, carried to the inbox that is read. Guarded
// by a shared secret, and silent for replies to noreply@coss.life.
apiApp.route("/email", inboundEmailApi);
apiApp.route("/platform", platformApi);

// GET /api/health — reports the API and database status.
apiApp.get("/health", async (c) => {
  const health = await checkHealth();
  return c.json({ ...health, domain: platformDomain() }, health.status === "ok" ? 200 : 503);
});

// GET /api/turso-status — connectivity check: lists the tables in Turso.
// It lives here rather than in an app route so the worker serves it too.
apiApp.get("/turso-status", async (c) => {
  const rawUrl = process.env["URL_DATABASE"] ?? "";
  const host = rawUrl.replace(/^(libsql|https?|wss?):\/\//, "").split("/")[0] ?? "";
  try {
    const { getTurso } = await import("@/lib/turso.server");
    const rs = await getTurso().execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY name",
    );
    return c.json({ ok: true, url: host, tables: rs.rows.map((r) => String(r["name"])) }, 200);
  } catch (err) {
    console.error("Turso connection failed:", err);
    return c.json(
      { ok: false, url: host, tables: [], error: "Could not reach the database." },
      502,
    );
  }
});

// No API route ever leaks an HTML crash page: the client always gets JSON,
// so a failed call shows a readable message instead of a parse error.
apiApp.onError(async (err, c) => {
  console.error("API error:", err);
  // Awaited, not fire-and-forget: a Cloudflare worker's isolate is torn down when
  // the reply goes out, so a report still in flight would be lost. The report is
  // bounded by its own flush timeout, so the reply is never held for long.
  await reportError(err, { path: new URL(c.req.url).pathname, method: c.req.method });
  return c.json({ error: err instanceof Error ? err.message : "Internal server error." }, 500);
});
apiApp.notFound((c) => c.json({ error: "Endpoint not found." }, 404));

export default apiApp;
