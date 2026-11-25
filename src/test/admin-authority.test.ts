import { beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { runWithRequest } from "../../worker/runtime-shim";
import { splitMemberName, findAdminMember } from "@/lib/admin-enrollment.server";

// "No admin without a member" and the platform owner's authority over one admin.
//
// Two halves: the pure rules and the roll lookup run here against an in-memory
// database, and the three new console routes are checked through the same Hono
// app the worker mounts, so a route that stopped refusing anonymous callers
// fails here instead of in production.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const { getDb } = await import("@/lib/db.server");
let client: Client;

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

async function call(path: string, body: unknown) {
  const api = await app;
  const request = new Request(`http://api.ccos.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://api.ccos.test" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

beforeAll(async () => {
  client = createClient({ url: ":memory:" });
  await client.execute(`
    CREATE TABLE church_members (
      id TEXT PRIMARY KEY NOT NULL,
      church_id TEXT NOT NULL,
      permanent_member_no TEXT NOT NULL,
      email TEXT
    )
  `);
  await client.execute({
    sql: `INSERT INTO church_members (id, church_id, permanent_member_no, email)
          VALUES (?, ?, ?, ?)`,
    args: ["mem_gnccc_001", "cch_gnccc_01", "CCOS-2026-00001", "Pastor@Church.org"],
  });
  vi.mocked(getDb).mockResolvedValue(drizzle(client) as never);
  await app;
}, 60_000);

describe("splitting an admin name for the roll", () => {
  it("takes the first word as the first name and the rest as the surname", () => {
    expect(splitMemberName("Ronnel Torralba")).toEqual({
      firstName: "Ronnel",
      lastName: "Torralba",
    });
  });

  it("keeps a multi-word surname together", () => {
    expect(splitMemberName("Maria Santos Dela Cruz")).toEqual({
      firstName: "Maria",
      lastName: "Santos Dela Cruz",
    });
  });

  it("uses the single name twice rather than leaving a surname blank", () => {
    expect(splitMemberName("Joyful")).toEqual({ firstName: "Joyful", lastName: "Joyful" });
  });
});

describe("looking up an admin's roll row", () => {
  it("finds the member even when the email casing differs", async () => {
    const found = await findAdminMember("cch_gnccc_01", "pastor@church.org");
    expect(found).toEqual({ id: "mem_gnccc_001", memberNo: "CCOS-2026-00001" });
  });

  it("ignores surrounding spaces around the address", async () => {
    const found = await findAdminMember("cch_gnccc_01", "  PASTOR@church.org  ");
    expect(found?.memberNo).toBe("CCOS-2026-00001");
  });

  it("reports nothing for an admin from another church", async () => {
    expect(await findAdminMember("cch_yesteam_03", "pastor@church.org")).toBeNull();
  });
});

describe("the console's admin routes", () => {
  it("refuses an edit without a platform staff session", async () => {
    const response = await call("/api/platform/churches/update-admin", {
      churchId: "cch_gnccc_01",
      adminId: "adm_gnccc_01",
      fullName: "Ronnel Torralba",
      email: "ronnel@ccos.life",
      title: "Tenant Owner",
      status: "active",
    });
    expect(response.status).toBe(401);
  });

  it("rejects a one-letter name before reaching the database", async () => {
    const response = await call("/api/platform/churches/update-admin", {
      churchId: "cch_gnccc_01",
      adminId: "adm_gnccc_01",
      fullName: "R",
      email: "ronnel@ccos.life",
      title: "Tenant Owner",
      status: "active",
    });
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe("Enter the admin's full name.");
  });

  it("rejects a password shorter than eight characters", async () => {
    const response = await call("/api/platform/churches/set-admin-password", {
      churchId: "cch_gnccc_01",
      adminId: "adm_gnccc_01",
      password: "short",
    });
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe("Use at least 8 characters for the password.");
  });

  it("refuses a password override without a session", async () => {
    const response = await call("/api/platform/churches/set-admin-password", {
      churchId: "cch_gnccc_01",
      adminId: "adm_gnccc_01",
      password: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(401);
  });

  it("refuses a roll re-sync without a session", async () => {
    const response = await call("/api/platform/churches/sync-admin-members", {
      churchId: "cch_gnccc_01",
    });
    expect(response.status).toBe(401);
  });

  it("names the missing church on a roll re-sync", async () => {
    const response = await call("/api/platform/churches/sync-admin-members", {});
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    // The shared route helper turns a missing field into a named sentence, which
    // is the wording every other console route already answers with.
    expect(body.error).toBe("Church id is required.");
  });
});
