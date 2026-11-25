import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  filterPortalRequests,
  formatPhilippinePhone,
  modulesForApproval,
  parsePriorityModules,
  portalRequestCounts,
  slugApplicationVerdict,
  type PortalRequestRecord,
} from "@/lib/portal-requests-directory";
import { devSearchSchema } from "@/lib/dev-search";

// Church portal requests: the rules that decide whether an application can
// become a tenant, and the two doors on `ccos-api` — the public one a pastor
// uses, and the console one that must refuse a stranger.
//
// No database is touched. The rules are pure functions, and every API call here
// is refused before a query could run: by the schema for the public form, by the
// staff guard for the console.

vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

function request(overrides: Partial<PortalRequestRecord> = {}): PortalRequestRecord {
  return {
    id: "req_1",
    churchName: "Cornerstone Community Church",
    desiredSlug: "cornerstone-qc",
    portalUrl: "https://cornerstone-qc.coss.life",
    city: "Quezon City",
    province: "Metro Manila",
    country: "Philippines",
    requesterFullName: "Pastor David Santos",
    requesterRole: "Senior Pastor",
    requesterEmail: "pastordavid@cornerstoneqc.ph",
    requesterPhone: "09175550192",
    approxCongregationSize: "300–700",
    requestReason: "We need check-in, tithe accounting and worship team rostering.",
    priorityModules: ["membership", "finance"],
    status: "pending",
    createdAt: "2026-12-18 04:31:00",
    updatedAt: "2026-12-18 04:31:00",
    ...overrides,
  };
}

describe("a requested address", () => {
  it("is cleaned up and accepted when it is free", () => {
    expect(slugApplicationVerdict("Cornerstone QC", [])).toEqual({ ok: true, slug: "cornerstone-qc" });
  });

  it("is refused when a church already answers there", () => {
    const verdict = slugApplicationVerdict("gnccc", ["gnccc"]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.message).toMatch(/already a church/i);
  });

  it("is refused when the platform keeps that address", () => {
    const verdict = slugApplicationVerdict("api", []);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.message).toMatch(/kept for the platform/i);
  });

  it("is refused when it is too short to be a name", () => {
    const verdict = slugApplicationVerdict("a", []);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.message).toMatch(/at least/i);
  });
});

describe("the modules an approved church receives", () => {
  it("keeps what they asked for and never drops the basics", () => {
    expect(modulesForApproval(["finance", "membership"])).toEqual([
      "dashboard",
      "users-roles",
      "settings",
      "finance",
      "membership",
    ]);
  });

  it("ignores a module the platform does not have", () => {
    expect(modulesForApproval(["finance", "time-machine"])).not.toContain("time-machine");
  });

  it("does not repeat a module chosen twice", () => {
    const modules = modulesForApproval(["finance", "finance"]);
    expect(modules.filter((id) => id === "finance")).toHaveLength(1);
  });
});

describe("the console table", () => {
  const rows = [
    request(),
    request({
      id: "req_2",
      churchName: "Living Hope",
      desiredSlug: "living-hope",
      portalUrl: "https://living-hope.coss.life",
      requesterFullName: "Sis. Maria Reyes",
      requesterEmail: "maria@livinghope.ph",
      status: "under_review",
    }),
    request({
      id: "req_3",
      churchName: "Grace Baptist",
      desiredSlug: "grace-baptist",
      portalUrl: "https://grace-baptist.coss.life",
      requesterEmail: "office@gracebaptist.ph",
      status: "provisioned",
    }),
  ];

  it("counts one number per status, and the total", () => {
    expect(portalRequestCounts(rows)).toEqual({
      all: 3,
      pending: 1,
      under_review: 1,
      approved: 0,
      provisioned: 1,
      rejected: 0,
    });
  });

  it("finds a church by its name, its address or its pastor", () => {
    expect(filterPortalRequests(rows, "grace", "all").map((row) => row.id)).toEqual(["req_3"]);
    expect(filterPortalRequests(rows, "cornerstone-qc", "all").map((row) => row.id)).toEqual(["req_1"]);
    expect(filterPortalRequests(rows, "maria", "all").map((row) => row.id)).toEqual(["req_2"]);
  });

  it("combines the search box with the status chip", () => {
    expect(filterPortalRequests(rows, "", "provisioned").map((row) => row.id)).toEqual(["req_3"]);
    expect(filterPortalRequests(rows, "grace", "pending")).toEqual([]);
  });
});

describe("what the console shows for a request", () => {
  it("writes a mobile number one way whatever was typed", () => {
    expect(formatPhilippinePhone("09175550192")).toBe("+63 917 555 0192");
    expect(formatPhilippinePhone("+63 917 555 0192")).toBe("+63 917 555 0192");
    expect(formatPhilippinePhone("(02) 8123 4567")).toBe("(02) 8123 4567");
  });

  it("reads the stored module list back without throwing on a bad value", () => {
    expect(parsePriorityModules('["finance","membership"]')).toEqual(["finance", "membership"]);
    expect(parsePriorityModules("not json")).toEqual([]);
    expect(parsePriorityModules(null)).toEqual([]);
  });

  it("opens the requests section from a hand-typed address", () => {
    expect(devSearchSchema.parse({ section: "requests", reqStatus: "pending" })).toMatchObject({
      section: "requests",
      reqStatus: "pending",
    });
    // Anything unknown falls back instead of throwing a 500 at the console.
    expect(devSearchSchema.parse({ section: "nonsense" }).section).toBe("overview");
    expect(devSearchSchema.parse({ reqStatus: "nonsense" }).reqStatus).toBe("all");
  });
});

async function call(path: string, body: unknown, method = "POST") {
  const api = await app;
  const request = new Request(`https://api.coss.life${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

beforeAll(async () => {
  await app;
}, 60_000);

describe("the public application form", () => {
  it("is routed by the worker, not the app", async () => {
    const response = await call("/api/public/portal-requests", {});
    expect(response.status).not.toBe(404);
  });

  it("asks for a real email address before anything is saved", async () => {
    const response = await call("/api/public/portal-requests", {
      churchName: "Cornerstone Community Church",
      desiredSlug: "cornerstone-qc",
      city: "Quezon City",
      province: "Metro Manila",
      requesterFullName: "Pastor David Santos",
      requesterRole: "Senior Pastor",
      requesterEmail: "not-an-email",
      requesterPhone: "09175550192",
      approxCongregationSize: "300–700",
      requestReason: "We need check-in, tithe accounting and worship team rostering.",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/valid email/i);
  });

  it("asks for the reason in a sentence, not a word", async () => {
    const response = await call("/api/public/portal-requests", {
      churchName: "Cornerstone Community Church",
      desiredSlug: "cornerstone-qc",
      city: "Quezon City",
      province: "Metro Manila",
      requesterFullName: "Pastor David Santos",
      requesterRole: "Senior Pastor",
      requesterEmail: "pastordavid@cornerstoneqc.ph",
      requesterPhone: "09175550192",
      approxCongregationSize: "300–700",
      requestReason: "need",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/20 characters/i);
  });

  it("names the missing church name", async () => {
    const response = await call("/api/public/portal-requests", { desiredSlug: "cornerstone-qc" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/church name/i);
  });
});

describe("the console review door", () => {
  const consoleRoutes: [string, unknown][] = [
    ["/api/platform/portal-requests/list", {}],
    ["/api/platform/portal-requests/detail", { id: "req_1" }],
    ["/api/platform/portal-requests/review", { id: "req_1", status: "under_review" }],
    ["/api/platform/portal-requests/approve", { id: "req_1" }],
    ["/api/platform/portal-requests/reject", { id: "req_1", reason: "Duplicate church" }],
  ];

  it.each(consoleRoutes)("refuses %s without a console session", async (path, body) => {
    const response = await call(path, body);
    expect(response.status).not.toBe(404);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign[-\s]?in/i);
  });

  it("refuses a decline that gives no reason", async () => {
    const response = await call("/api/platform/portal-requests/reject", { id: "req_1", reason: "" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/why the request is being declined/i);
  });
});
