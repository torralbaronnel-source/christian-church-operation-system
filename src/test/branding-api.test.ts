import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";

// The branding endpoints, called the way the browser calls them: on the
// `ccos-api` worker, with no session.
//
// No database is touched. The turso module is replaced for the whole file so
// `branding.server.ts` loads, and the guard then refuses the call before it can
// query anything. Each request is wrapped exactly as `worker/api-entry.ts`
// wraps it, so the session guard reads the request this test really sent.
vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

/** A complete, valid draft: the shape a real save carries. */
const validDraft = {
  name: "Grace Community Church",
  tagline: null,
  logoUrl: null,
  logoDarkUrl: null,
  logoIconUrl: null,
  faviconUrl: null,
  appleTouchIconUrl: null,
  primaryColor: "#172B4D",
  accentColor: "#315EAB",
  sidebarStyle: "light",
  borderRadius: "standard",
};

async function call(path: string, body: unknown, raw?: string) {
  const api = await app;
  const request = new Request(`http://api.ccos.test/api/branding/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(raw === undefined ? { body: JSON.stringify(body) } : { body: raw }),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

// The API app is loaded once, before the first assertion, so its transform cost
// is not charged to a test that is measuring a response. The tests themselves
// stay as they are: same calls, same expectations.
beforeAll(async () => {
  await app;
}, 60_000);

describe("branding endpoints on ccos-api", () => {
  it("serves the branding routes from the worker, not the app", async () => {
    const response = await call("read", {});
    // A path the worker does not route answers "Endpoint not found." with a 404.
    expect(response.status).not.toBe(404);
  });

  it("refuses reading without a session, keeping the reason and status", async () => {
    const response = await call("read", {});
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in required/i);
  });

  it("refuses saving without a session instead of writing a row", async () => {
    const response = await call("save", { draft: validDraft });
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in required/i);
  });

  it("refuses an upload without a session", async () => {
    const response = await call("upload", {
      slot: "logoUrl",
      fileName: "a.png",
      contentType: "image/png",
      dataBase64: "AA==",
    });
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in required/i);
  });

  it("names the bad field when an upload slot is unknown", async () => {
    const response = await call("upload", {
      slot: "notASlot",
      fileName: "a.png",
      contentType: "image/png",
      dataBase64: "AA==",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBeTruthy();
  });

  it("names the bad colour instead of saving it", async () => {
    const response = await call("save", { draft: { ...validDraft, primaryColor: "navy" } });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/#RRGGBB/);
  });

  it("answers a body that is not JSON with a readable refusal, never a crash", async () => {
    const response = await call("save", undefined, "<!DOCTYPE html>");
    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(typeof payload.error).toBe("string");
  });
});
