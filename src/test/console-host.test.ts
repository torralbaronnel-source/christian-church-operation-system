// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { devCookieName, issueDevSession } from "@/lib/dev-access.server";
import {
  currentHostResolution,
  extractHost,
  isConsoleHostName,
  servesDeveloperConsole,
} from "@/lib/host-resolution";
import { consoleHostName, consoleUrl } from "@/lib/platform-domain";

// A browser that had signed in to the console kept a `ccos_dev_session` cookie on
// the platform's parent domain, which a church subdomain also receives. `/api/auth/me`
// then answered `tier: "platform"` there, the portal redirected to `/dev`, and the
// church's visitor landed in the super admin console on the church's own address.
// These tests pin the boundary: the console is answered on the platform root only.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const OWNER = {
  id: "pst_owner_01",
  workosUserId: "user_owner_01",
  email: "developer@coss.life",
  fullName: "Platform Owner",
  platformRole: "owner",
  status: "active",
};

let client: Client;

/** `/api/auth/me`, shaped like a browser on the given address. */
function me(host: string, cookie?: string) {
  const request = new Request("https://ccos-api.example/api/auth/me", {
    headers: {
      "x-forwarded-host": host,
      "x-forwarded-proto": "https",
      ...(cookie ? { cookie } : {}),
    },
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

beforeEach(async () => {
  vi.resetAllMocks();
  process.env["CCOS_SESSION_SECRET"] = "test-session-secret-that-is-long-enough";
  client = createClient({ url: ":memory:" });
  // The two console tables as the live database defines them.
  await client.executeMultiple(`
    CREATE TABLE platform_users ( id TEXT PRIMARY KEY NOT NULL, workos_user_id TEXT NOT NULL, email TEXT NOT NULL, full_name TEXT NOT NULL, platform_role TEXT NOT NULL DEFAULT 'moderator', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (current_timestamp), updated_at TEXT NOT NULL DEFAULT (current_timestamp) );
    CREATE TABLE platform_auth_sessions ( id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE, workos_user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (current_timestamp) );
    INSERT INTO platform_users(id,workos_user_id,email,full_name,platform_role,status)
      VALUES ('${OWNER.id}','${OWNER.workosUserId}','${OWNER.email}','${OWNER.fullName}','${OWNER.platformRole}','${OWNER.status}');
  `);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
});

afterEach(() => {
  client.close();
  delete process.env["CCOS_SESSION_SECRET"];
});

describe("servesDeveloperConsole", () => {
  it("covers the platform's own addresses and the console's", () => {
    for (const host of ["coss.life", "www.coss.life", "localhost", "dev.coss.life", "dev.localhost"]) {
      expect(servesDeveloperConsole(extractHost({ host, url: "http://localhost/" })), host).toBe(true);
    }
    for (const host of ["yesteam.coss.life", "gnccc.coss.life", "yesteam.church"]) {
      expect(servesDeveloperConsole(extractHost({ host, url: "http://localhost/" })), host).toBe(false);
    }
  });

  it("knows the console's own address apart from the product's", () => {
    // Both serve the console, but only one of them is the console *site*: the
    // product root is the shop window and must not turn into a console page.
    const consoleHost = extractHost({ host: "dev.coss.life", url: "http://localhost/" });
    const root = extractHost({ host: "coss.life", url: "http://localhost/" });
    expect(consoleHost.isConsoleHost).toBe(true);
    expect(root.isConsoleHost).toBe(false);
    // `dev` is a reserved label, so it is the platform's host, never a church.
    expect(consoleHost.subdomainSlug).toBeNull();
    expect(consoleHost.isPlatformRoot).toBe(true);
  });

  it("builds the console's address from the platform domain", () => {
    expect(consoleHostName()).toBe("dev.coss.life");
    expect(isConsoleHostName("dev.coss.life")).toBe(true);
    expect(isConsoleHostName("yesteam.coss.life")).toBe(false);
    expect(consoleUrl("/")).toBe("https://dev.coss.life/");
    expect(consoleUrl("/console")).toBe("https://dev.coss.life/console");
    // A path typed without its slash still lands on a real page.
    expect(consoleUrl("console")).toBe("https://dev.coss.life/console");
  });

  it("counts a reserved label as the platform's own host", () => {
    // `api`, `edge` and the rest belong to the platform, so they are not churches
    // and never reach a tenant. Only a church's address is kept off the console.
    for (const host of ["api.coss.life", "edge.coss.life"]) {
      const resolved = extractHost({ host, url: "http://localhost/" });
      expect(resolved.subdomainSlug).toBeNull();
      expect(resolved.isPlatformRoot).toBe(true);
    }
  });

  it("never treats a reserved label as a church", () => {
    // `www` is the platform's own address. Reading it as a church called "www"
    // hid the product page there behind a portal that does not exist.
    const www = extractHost({ host: "www.coss.life", url: "http://localhost/" });
    expect(www.subdomainSlug).toBeNull();
    expect(www.isPlatformRoot).toBe(true);
  });

  it("reports the platform root where there is no browser", () => {
    // The server has no `window`; the request's own headers are the truth there.
    expect(currentHostResolution().isPlatformRoot).toBe(true);
  });
});

describe("the session endpoint on a church address", () => {
  it("does not answer with the console session", async () => {
    const token = await issueDevSession(OWNER as never);
    const response = await me("yesteam.coss.life", `${devCookieName}=${token}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { authenticated: boolean; tier?: string };
    expect(body.authenticated).toBe(false);
    // The exact answer that sent the visitor to /dev.
    expect(body.tier).toBeUndefined();
  });

  it("does not answer on a church's own domain either", async () => {
    const token = await issueDevSession(OWNER as never);
    const body = (await (await me("yesteam.church", `${devCookieName}=${token}`)).json()) as {
      authenticated: boolean;
      tier?: string;
    };
    expect(body.authenticated).toBe(false);
    expect(body.tier).toBeUndefined();
  });

  it("still answers with the console session on the platform root", async () => {
    const token = await issueDevSession(OWNER as never);
    const body = (await (await me("coss.life", `${devCookieName}=${token}`)).json()) as {
      authenticated: boolean;
      tier?: string;
      platformRole?: string;
    };
    expect(body.tier).toBe("platform");
    expect(body.platformRole).toBe("owner");
  });

  it("answers on the console's own address, which is where staff work now", async () => {
    // The console moved to `dev.coss.life`. That address is the platform's own
    // host, so a staff cookie there must sign the console in — otherwise the new
    // address would show a sign-in the session could never clear.
    const token = await issueDevSession(OWNER as never);
    const body = (await (await me("dev.coss.life", `${devCookieName}=${token}`)).json()) as {
      authenticated: boolean;
      tier?: string;
      platformRole?: string;
    };
    expect(body.tier).toBe("platform");
    expect(body.platformRole).toBe("owner");
  });
});
