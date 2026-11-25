import { Hono } from "hono";
import { platformDomain } from "@/lib/platform-domain";

// The API's own description, for a person rather than a browser.
//
// Only facts are written here: the document lists the addresses that exist and
// the module prefixes the app actually mounts, taken from the router itself. It
// deliberately does not invent per-endpoint details it cannot verify - a wrong
// API document is worse than a short one, because people trust it.
//
// The viewer is Scalar's standalone script, loaded from its CDN: no build step,
// and the same document is readable as JSON by anything that wants it.

/** The module prefixes mounted in `src/api/app.ts`, in mounting order. */
const MODULES = [
  ["/api/churches", "Church access and portal provisioning"],
  ["/api/auth", "Church sign-in, sessions, and multi-church selection"],
  ["/api/platform-auth", "Developer console sign-in"],
  ["/api/guards", "Permission checks"],
  ["/api/branding", "Church branding assets"],
  ["/api/public", "The public church application form"],
  ["/api/public/churches", "Prayer needs from a church's own website"],
  ["/api/membership", "Members, households, and the directory"],
  ["/api/households", "Household records"],
  ["/api/people", "People records"],
  ["/api/events", "Services, events, and check-ins"],
  ["/api/certificates", "Water baptism, dedication, wedding, membership class"],
  ["/api/finance", "Tithes, offerings, expenses, budgets, and reports"],
  ["/api/transfers", "Fund transfers"],
  ["/api/support", "Church support tickets"],
  ["/api/landing-page", "The church's public page"],
  ["/api/pastoral-care", "Pastoral notes and follow-up"],
  ["/api/prayer", "Prayer requests across the three walls"],
  ["/api/privacy", "Consent, exports, erasure, and the privacy desk"],
  ["/api/account", "Account profile and preferences"],
  ["/api/roles", "Roles and permissions"],
  ["/api/platform/branding", "Platform branding"],
  ["/api/platform/tenants", "Tenant lifecycle"],
  ["/api/platform/portal-requests", "Church applications"],
  ["/api/platform/organization", "Region, district, church, and relationships"],
  ["/api/platform/health", "Service health for the console"],
  ["/api/platform", "Churches, admins, and platform settings"],
] as const;

function openApiDocument(origin: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "COSS.life API",
      version: "4.0.0",
      description:
        "The CCOS API, served by the ccos-api worker. Church data is reached through a signed-in session; the console is reached through a platform staff session. Every tenant read or write is scoped by the session and never by a value sent in the request.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/health": {
        get: {
          summary: "Whether the API and database answer",
          responses: { "200": { description: "The API is up and the database answered." }, "503": { description: "The API is up but the database is not answering." } },
        },
      },
      "/api/turso-status": {
        get: {
          summary: "Table count and database host, for a connectivity check",
          responses: { "200": { description: "Connected." }, "502": { description: "The database could not be reached." } },
        },
      },
      "/api/docs/openapi.json": {
        get: { summary: "This document", responses: { "200": { description: "The OpenAPI document." } } },
      },
      "/api/platform/health": {
        post: {
          summary: "Service health for the console (platform staff session required)",
          responses: { "200": { description: "One report per service." }, "401": { description: "Not signed in to the console." } },
        },
      },
    },
    // The module prefixes, so a reader can find the endpoints that need a session
    // without this document pretending to describe each one.
    "x-ccos-modules": MODULES.map(([prefix, about]) => ({ prefix, about })),
  };
}

export const docsApi = new Hono();

docsApi.get("/openapi.json", (c) => {
  const url = new URL(c.req.url);
  return c.json(openApiDocument(`${url.protocol}//${url.host}`));
});

docsApi.get("/", (c) => {
  const url = new URL(c.req.url);
  const spec = `${url.protocol}//${url.host}/api/docs/openapi.json`;
  return c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>COSS.life API reference</title>
    <style>
      body { margin: 0; background: #f8f9fc; font-family: Inter, system-ui, sans-serif; }
      .note { padding: 16px 20px; color: #5b6474; font-size: 14px; }
      .note a { color: #1d4ed8; }
    </style>
  </head>
  <body>
    <p class="note">
      ${platformDomain()} — every module below is served by <code>ccos-api</code>.
      The raw document is at <a href="${spec}">${spec}</a>.
    </p>
    <script id="api-reference" data-url="${spec}"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`);
});
