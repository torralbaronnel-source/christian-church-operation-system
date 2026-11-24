import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";

// The phase 5 endpoints on the `ccos-api` worker, called the way the browser
// calls them: support tickets, the church website, pastoral care, the account
// area, the baseline roles and the developer console.
//
// No database is touched. The turso module is replaced so the server modules
// load, and every guard refuses before a query can run. Each request is wrapped
// exactly as `worker/api-entry.ts` wraps it, so the guard reads what this test
// really sent.
vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

/** Endpoints that ask for a church session, with a body that reaches the guard. */
const churchRoutes: [string, unknown][] = [
  // Support tickets — the church side only.
  ["/api/support/list", {}],
  [
    "/api/support/create",
    {
      draft: {
        title: "Check-in is slow",
        description: "It takes a while on Sunday.",
        type: "bug",
        module: "attendance",
        priority: "normal",
      },
    },
  ],
  ["/api/support/reply", { ticketId: "tck_1", message: "Any update?" }],
  // The church website.
  ["/api/landing-page/read", {}],
  ["/api/landing-page/save", { changes: { isPublished: true } }],
  // Pastoral care.
  ["/api/pastoral-care/list", {}],
  ["/api/pastoral-care/save", { memberId: "mem_1", notes: "Visited the family." }],
  // Audit trail.
  ["/api/account/audit", {}],
  ["/api/account/audit-entity", { entityId: "mem_1" }],
];

/** Endpoints that ask for a platform staff session instead. */
const consoleRoutes: [string, unknown][] = [
  ["/api/support/queue", {}],
  ["/api/support/update", { id: "tck_1", status: "in_progress" }],
  [
    "/api/support/staff-reply",
    { id: "tck_1", reply: { message: "Looking into it.", internal: true } },
  ],
  ["/api/platform/churches/list", {}],
  [
    "/api/platform/churches/create",
    { name: "Grace Fellowship", slug: "grace-fellowship", enabledModules: [] },
  ],
  ["/api/platform/churches/check-domain", { id: "ch_1" }],
  ["/api/platform/churches/domain-report", { id: "ch_1" }],
  ["/api/roles/provision", { churchId: "ch_1" }],
  ["/api/roles/missing", { churchId: "ch_1" }],
];

async function call(path: string, body: unknown, method: "GET" | "POST" = "POST") {
  const api = await app;
  const request = new Request(`http://api.ccos.test${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

beforeAll(async () => {
  await app;
}, 60_000);

describe("phase 5 endpoints on ccos-api", () => {
  it.each([...churchRoutes, ...consoleRoutes])(
    "routes %s on the worker, not the app",
    async (path, body) => {
      const response = await call(path, body);
      // A path the worker does not route answers "Endpoint not found." with 404.
      expect(response.status).not.toBe(404);
    },
  );

  it.each(churchRoutes)(
    "refuses %s without a church session, keeping the reason",
    async (path, body) => {
      const response = await call(path, body);
      expect(response.status).toBe(401);
      expect((await response.json()).error).toMatch(/sign in/i);
    },
  );

  it.each(consoleRoutes)(
    "refuses %s without a console session, keeping the reason",
    async (path, body) => {
      const response = await call(path, body);
      expect(response.status).not.toBe(404);
      const payload = await response.json();
      // Two console endpoints answer with a result object (`ok: false`) because
      // the app's own server functions did; the console screens read `.ok`. Either
      // shape is a refusal, and either way the reason must reach the caller.
      if (response.status === 200) expect(payload.ok).toBe(false);
      else expect(response.status).toBe(401);
      // The console guard names its own door ("sign-in") rather than a church sign-in.
      expect(payload.error).toMatch(/sign[-\s]?in/i);
    },
  );

  it("reports the console sign-in state as signed out", async () => {
    const response = await call("/api/platform/access", {}, "GET");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      enforced: true,
      authenticated: false,
      staff: null,
    });
  });

  it("names the missing field when a ticket has no title", async () => {
    const response = await call("/api/support/create", {
      draft: {
        description: "Something is broken.",
        type: "bug",
        module: "members",
        priority: "normal",
      },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/title/i);
  });

  it("names the missing field when a service time has no name", async () => {
    const response = await call("/api/landing-page/save", {
      changes: { services: [{ time: "9:00 AM" }] },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/service time name is required/i);
  });

  it("names the missing field when a pastoral note is too short", async () => {
    const response = await call("/api/pastoral-care/save", { memberId: "mem_1", notes: "ok" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/short note/i);
  });
});
