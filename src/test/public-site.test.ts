import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { showsPublicSite } from "@/features/church-landing/public-site";

// A church address used to show its welcome page to every visitor as soon as the
// domain resolved to a church — the module switch in the developer console and
// the church's own publish switch were checked nowhere on that path. A church
// whose page was unpublished, or whose `landing-page` module was off, still
// looked live to the public.
//
// These cases prove the door now obeys both switches, and that a church which
// never touched the studio keeps the starter page it always had.

const MODULES_ON = JSON.stringify(["dashboard", "membership", "landing-page"]);

describe("when a church address shows a public page", () => {
  it("shows it when the module is on and the page is published", () => {
    expect(showsPublicSite({ enabledModules: ["landing-page"], landingPagePublished: true })).toBe(true);
  });

  it("sends the visitor to sign in when the developer console switched the module off", () => {
    // The page is published, and it still must not be served.
    expect(showsPublicSite({ enabledModules: ["dashboard", "membership"], landingPagePublished: true })).toBe(false);
  });

  it("sends the visitor to sign in when the church has not published its page", () => {
    expect(showsPublicSite({ enabledModules: ["landing-page"], landingPagePublished: false })).toBe(false);
  });

  it("keeps the starter page for a church that never opened the studio", () => {
    // No stored page at all: the starter page is what it has always served.
    expect(showsPublicSite({ enabledModules: ["landing-page"], landingPagePublished: undefined })).toBe(true);
  });

  it("shows nothing for an address that names no church", () => {
    expect(showsPublicSite(null)).toBe(false);
    expect(showsPublicSite(undefined)).toBe(false);
  });

  it("treats a church with no readable module list as switched off", () => {
    // Fail closed: unreadable settings grant nothing.
    expect(showsPublicSite({ landingPagePublished: true })).toBe(false);
    expect(showsPublicSite({ enabledModules: [], landingPagePublished: true })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The same rule fed by the endpoint the browser actually asks.
// ---------------------------------------------------------------------------

vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));
vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  authenticatePassword: vi.fn(),
  updateWorkosUserProfile: vi.fn(),
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const authApi = vi.hoisted(async () => {
  const { authApi } = await import("@/api/auth.server");
  return authApi;
});

let client: Client;

async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{
    name: string;
    dataType: string;
  }>;
  const definitions = columns.map((column) => {
    const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function insert(sql: string, args: Array<string | number | null>) {
  await client.execute({ sql, args });
}

async function church(id: string, slug: string, modules: string) {
  await insert(
    "INSERT INTO churches (id, name, slug, enabled_modules, status, dns_status) VALUES (?, ?, ?, ?, ?, ?)",
    [id, slug.toUpperCase(), slug, modules, "active", "verified"],
  );
}

/** Ask the endpoint the browser asks, on a church's own address. */
async function askDomain(slug: string) {
  const app = await authApi;
  const response = await app.request(`/domain?host=${encodeURIComponent(`${slug}.coss.life`)}`, {
    headers: { host: `${slug}.coss.life` },
  });
  return (await response.json()) as {
    slug?: string;
    enabledModules?: string[];
    landingPagePublished?: boolean;
  } | null;
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  await createTable("churches", schema.churches);
  await createTable("church_landing_pages", schema.churchLandingPages);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
});

afterEach(() => {
  client.close();
});

describe("the church lookup that feeds the door", () => {
  it("says a published page is published", async () => {
    await church("cch_live", "live", MODULES_ON);
    await insert("INSERT INTO church_landing_pages (church_id, is_published) VALUES (?, ?)", ["cch_live", 1]);

    const answer = await askDomain("live");

    expect(answer?.landingPagePublished).toBe(true);
    expect(showsPublicSite(answer)).toBe(true);
  });

  it("says an unpublished page is a draft, so the door stays shut", async () => {
    // This is the live shape of the fault: the module was on and the page was a
    // stored draft, and visitors were still shown it.
    await church("cch_draft", "draft", MODULES_ON);
    await insert("INSERT INTO church_landing_pages (church_id, is_published) VALUES (?, ?)", ["cch_draft", 0]);

    const answer = await askDomain("draft");

    expect(answer?.landingPagePublished).toBe(false);
    expect(showsPublicSite(answer)).toBe(false);
  });

  it("counts a church with no stored page as published, so its starter page keeps working", async () => {
    await church("cch_starter", "starter", MODULES_ON);

    const answer = await askDomain("starter");

    expect(answer?.landingPagePublished).toBe(true);
    expect(showsPublicSite(answer)).toBe(true);
  });

  it("carries the module list, so a church with the module off is turned away", async () => {
    await church("cch_nomodule", "nomodule", JSON.stringify(["dashboard", "membership"]));
    await insert("INSERT INTO church_landing_pages (church_id, is_published) VALUES (?, ?)", ["cch_nomodule", 1]);

    const answer = await askDomain("nomodule");

    expect(answer?.enabledModules).not.toContain("landing-page");
    expect(showsPublicSite(answer)).toBe(false);
  });

  it("answers nothing for an address that names no church", async () => {
    await church("cch_someone", "someone", MODULES_ON);

    expect(await askDomain("nosuchchurch")).toBeNull();
  });
});
