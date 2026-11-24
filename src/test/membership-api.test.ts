import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";

// The membership, households and people endpoints on the `ccos-api` worker,
// called the way the browser calls them.
//
// No database is touched: the turso module is replaced so the server modules
// load, and the guards refuse each call before a query can run. Every request is
// wrapped exactly as `worker/api-entry.ts` wraps it, so the session guard reads
// the request this test really sent.
vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

const routes: [string, unknown][] = [
  ["/api/membership/list", {}],
  ["/api/membership/attendance-recency", {}],
  ["/api/membership/next-no", {}],
  ["/api/membership/church-name", {}],
  ["/api/membership/current-church-name", {}],
  ["/api/households/list", {}],
  ["/api/households/sync", {}],
  ["/api/people/list", {}],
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

describe("membership, household and people endpoints on ccos-api", () => {
  it.each(routes)("routes %s from the worker, not the app", async (path) => {
    const response = await call(path, {});
    // A path the worker does not route answers "Endpoint not found." with 404.
    expect(response.status).not.toBe(404);
  });

  it.each(routes)("refuses %s without a session, keeping the reason", async (path) => {
    const response = await call(path, {});
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in/i);
  });

  it("names the missing field when a member has no first name", async () => {
    const response = await call("/api/membership/create", { lastName: "Cruz" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/first name/i);
  });

  it("names the missing field when a family has no name", async () => {
    const response = await call("/api/households/create", { draft: { familyName: " " } });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/family name/i);
  });

  it("refuses the demo church by name instead of writing a row", async () => {
    const response = await call("/api/households/create", {
      churchId: "demo-church",
      draft: { familyName: "Demo Family" },
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatch(/demo church/i);
  });
});
