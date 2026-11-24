import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";

// The Schedule Event, Attendance and Certificate endpoints on the `ccos-api`
// worker, called the way the browser calls them.
//
// No database is touched: the turso module is replaced so the server modules
// load, and the guards refuse each call before a query can run. Every request is
// wrapped exactly as `worker/api-entry.ts` wraps it, so the guard reads the
// request this test really sent.
vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

const routes: [string, unknown][] = [
  ["/api/events/list", {}],
  ["/api/events/attendance", { eventId: "evt_1" }],
  ["/api/certificates/list", {}],
  ["/api/certificates/for-member", { memberId: "mem_1" }],
];

async function call(path: string, body: unknown) {
  const api = await app;
  const request = new Request(`http://api.ccos.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

beforeAll(async () => {
  await app;
}, 60_000);

describe("event, attendance and certificate endpoints on ccos-api", () => {
  it.each(routes)("routes %s from the worker, not the app", async (path, body) => {
    const response = await call(path, body);
    // A path the worker does not route answers "Endpoint not found." with 404.
    expect(response.status).not.toBe(404);
  });

  it.each(routes)("refuses %s without a session, keeping the reason", async (path, body) => {
    const response = await call(path, body);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in/i);
  });

  it("names the missing field when an event has no date", async () => {
    const response = await call("/api/events/create", { title: "Youth Night", location: "Hall" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/date/i);
  });

  it("names the missing field when a check-in has no member", async () => {
    const response = await call("/api/events/checkin", {
      eventId: "evt_1",
      method: "qr",
      actorRole: "church-admin",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/member number/i);
  });

  it("keeps recorded attendance permanent, as the app always answered", async () => {
    const response = await call("/api/events/undo-checkin", { id: "att_1" });
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error).toMatch(/cannot be removed/i);
  });
});
