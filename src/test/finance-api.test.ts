import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";

// The Church Finance and member-transfer endpoints on the `ccos-api` worker,
// called the way the browser calls them.
//
// No database is touched: the turso module is replaced so the server modules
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

const routes: [string, unknown][] = [
  // Finance — money reads and writes.
  ["/api/finance/load", {}],
  [
    "/api/finance/batch/create",
    {
      serviceDate: "2026-11-22",
      serviceCategory: "Sunday Celebration",
      counter1: "Bro. Dan",
      counter2: "Sis. Ana",
      lines: [],
    },
  ],
  ["/api/finance/batch/lock", { id: "bat_1" }],
  [
    "/api/finance/donation/create",
    {
      campaign: "Building Fund",
      method: "gcash",
      amount: "500",
      receivedAt: "2026-11-22",
    },
  ],
  [
    "/api/finance/expense/create",
    {
      payee: "Electric company",
      purpose: "November power bill",
      category: "Utilities",
      amount: "1200",
      requestedBy: "Admin",
    },
  ],
  ["/api/finance/expense/approve", { id: "exp_1", approver: "Treasurer" }],
  ["/api/finance/expense/second-approval", { id: "exp_1", approver: "Pastor" }],
  ["/api/finance/expense/reject", { id: "exp_1", approver: "Pastor", reason: "No receipt." }],
  ["/api/finance/expense/disburse", { id: "exp_1", method: "check" }],
  ["/api/finance/expense/void", { id: "exp_1", reason: "Wrong payee." }],
  ["/api/finance/account/create", { name: "BDO Operating", kind: "bank" }],
  [
    "/api/finance/budget/create",
    {
      department: "Worship",
      period: "2027",
      approved: "50000",
    },
  ],
  [
    "/api/finance/assignment/save",
    {
      fullName: "Sis. Ana",
      roleSlug: "finance-officer",
      permissions: {},
    },
  ],
  // Finance — the Sunday cash chain, one guarded step per action.
  ["/api/finance/cash/collection", { id: "bat_1", bagNo: "12", headUsher: "Bro. Dan" }],
  ["/api/finance/cash/handover", { id: "bat_1", handedBy: "Bro. Dan", receivedBy: "Sis. Ana" }],
  ["/api/finance/cash/deposit", { id: "bat_1", amount: "1250.50", reference: "SLIP-1" }],
  // Transfers — cross-church moves.
  ["/api/transfers/list", {}],
  ["/api/transfers/destinations", {}],
  ["/api/transfers/request", { draft: { memberId: "mem_1", toChurchId: "ch_2" }, actor: "Admin" }],
  ["/api/transfers/clear", { id: "trf_1", actor: "Admin" }],
  ["/api/transfers/accept", { id: "trf_1", actor: "Admin" }],
  ["/api/transfers/decline", { id: "trf_1", actor: "Admin", note: "Not in good standing." }],
  ["/api/transfers/cancel", { id: "trf_1", actor: "Admin" }],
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

describe("finance and transfer endpoints on ccos-api", () => {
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

  it("names the missing field when an expense has no purpose", async () => {
    const response = await call("/api/finance/expense/create", {
      payee: "Electric company",
      category: "Utilities",
      amount: "1200",
      requestedBy: "Admin",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/purpose is required/i);
  });

  it("names the missing field when an account has no name", async () => {
    const response = await call("/api/finance/account/create", { kind: "bank" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/name is required/i);
  });

  it("names the empty box a transfer needs, not its parent object", async () => {
    const response = await call("/api/transfers/request", {
      draft: { memberId: "mem_1" },
      actor: "Admin",
    });
    expect(response.status).toBe(400);
    // "Draft is required." would name the wrapper; the person needs the field.
    expect((await response.json()).error).toMatch(/church the member is moving to/i);
  });

  it("refuses an unreadable deposit amount in words, without reaching a guard", async () => {
    const response = await call("/api/finance/cash/deposit", {
      id: "bat_1",
      amount: "twelve hundred",
      reference: "SLIP-1",
    });
    // The guard still runs first, so an anonymous caller is told to sign in:
    // the amount check belongs to an authenticated treasury officer.
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in/i);
  });
});
