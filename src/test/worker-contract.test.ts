import { describe, expect, it } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "@tanstack/react-start/server";

// Guards for the worker contract described in docs/hono-migration-plan.md §8.
// Two rules decide whether a browser can show the real reason a call failed,
// and both are easy to break silently, so they are pinned here:
//   1. an unknown path is JSON, never an HTML crash page;
//   2. every answer names the calling site, or the browser hides the message.
const ORIGIN = "https://portal.example.church";

function call(path: string, method = "POST") {
  const request = new Request(`https://ccos-api.example${path}`, {
    method,
    headers: { origin: ORIGIN, "content-type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

describe("worker contract", () => {
  it("answers an unknown path with JSON, not a crash page", async () => {
    const response = await call("/api/does-not-exist");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({ error: "Endpoint not found." });
  });

  it("names the calling site on a reply that never reached a module", async () => {
    const response = await call("/api/does-not-exist");
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("answers the CORS preflight without a session", async () => {
    const request = new Request("https://ccos-api.example/api/health", {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "GET" },
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("keeps a refusal readable: the guard's own words travel with the status", async () => {
    const response = await call("/api/branding/read");
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("Sign in required.");
  });
});
