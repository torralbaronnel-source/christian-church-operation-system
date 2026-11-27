import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getActivityDb, getDb } from "@/lib/db.server";
import {
  RATE_LIMIT_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  rateLimitClientKey,
  rateLimitExceeded,
  rateLimitRuleFor,
  rateLimitRules,
} from "@/lib/rate-limit-directory";
import { takeRateLimit } from "@/lib/rate-limit.server";

// The requests that arrive without signing in, and the counter that watches them.
//
// Two things are being proved. First the rules: which routes are counted, how a
// caller is named, and the deliberate exception for sign-in, which counts failed
// attempts in its own place. Second the counter: that a seventh request from the
// same address is refused after six, that the refusal does not spill onto anyone
// else, that the window rolls over, and that a counter which cannot be read
// refuses instead of quietly allowing.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn(), activityStoreName: vi.fn() }));

const THROTTLE_DDL = `CREATE TABLE church_auth_throttle (
  id TEXT PRIMARY KEY NOT NULL,
  church_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);`;

async function freshDb() {
  const client = createClient({ url: ":memory:" });
  const db = drizzle(client);
  await client.execute(THROTTLE_DDL);
  vi.mocked(getDb).mockResolvedValue(db as never);
  vi.mocked(getActivityDb).mockResolvedValue(db as never);
  // The client is returned beside the Drizzle handle because raw inspection goes
  // through it directly — a string is not a Drizzle statement.
  return { db, client };
}

const PROBE = {
  id: "probe",
  method: "POST",
  pattern: "/api/probe",
  limit: 6,
  windowSeconds: 600,
  why: "a rule built for the test",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("which requests are counted", () => {
  it("counts the public card check and leaves its reads alone", () => {
    expect(rateLimitRuleFor("POST", "/api/public/pass")?.id).toBe("public-pass");
    // A GET is a different route with a different job.
    expect(rateLimitRuleFor("GET", "/api/public/pass")).toBeNull();
  });

  it("treats a trailing slash as the same route, so it is not a way round the limit", () => {
    expect(rateLimitRuleFor("POST", "/api/public/pass/")?.id).toBe("public-pass");
    expect(rateLimitRuleFor("POST", "/api/public/pass///")?.id).toBe("public-pass");
  });

  it("matches a church's own address for the prayer forms, one segment only", () => {
    expect(rateLimitRuleFor("POST", "/api/public/churches/yes-team/prayer-requests")?.id).toBe(
      "prayer-request",
    );
    // Two segments is not a church slug, so it is not that route.
    expect(rateLimitRuleFor("POST", "/api/public/churches/yes/team/prayer-requests")).toBeNull();
    expect(rateLimitRuleFor("POST", "/api/public/churches//prayer-requests")).toBeNull();
  });

  it("covers the address lookup, the inbound mail hook and the hub's seat read", () => {
    expect(rateLimitRuleFor("POST", "/api/platform/logins/check")?.id).toBe("login-lookup");
    expect(rateLimitRuleFor("POST", "/api/email/inbound")?.id).toBe("inbound-email");
    expect(rateLimitRuleFor("POST", "/api/auth/hub-seats")?.id).toBe("hub-seats");
  });

  it("leaves sign-in alone on purpose: it counts failed attempts in its own place", () => {
    expect(rateLimitRuleFor("POST", "/api/auth/login")).toBeNull();
  });

  it("leaves the signed-in routes and the health check alone", () => {
    expect(rateLimitRuleFor("GET", "/api/health")).toBeNull();
    expect(rateLimitRuleFor("POST", "/api/finance/expenses/write")).toBeNull();
    expect(rateLimitRuleFor("POST", "/api/membership/list")).toBeNull();
  });

  it("gives every rule a real allowance, a real window and an id of its own", () => {
    const ids = new Set<string>();
    for (const rule of rateLimitRules) {
      expect(rule.limit).toBeGreaterThan(0);
      expect(rule.windowSeconds).toBeGreaterThan(0);
      expect(rule.why.length).toBeGreaterThan(10);
      expect(ids.has(rule.id)).toBe(false);
      ids.add(rule.id);
      // Every rule must be reachable through the matcher, or it guards nothing.
      const probe = rule.pattern.replace(":slug", "a-church");
      expect(rateLimitRuleFor(rule.method, probe)?.id).toBe(rule.id);
    }
  });
});

describe("naming the caller", () => {
  const headers = (map: Record<string, string>) => (name: string) => map[name.toLowerCase()];

  it("believes Cloudflare's own header first", () => {
    expect(rateLimitClientKey(headers({ "cf-connecting-ip": "203.0.113.9", "x-real-ip": "10.0.0.1" }))).toBe(
      "203.0.113.9",
    );
  });

  it("falls back to the real address, then to the first forwarded hop", () => {
    expect(rateLimitClientKey(headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(rateLimitClientKey(headers({ "x-forwarded-for": "198.51.100.5, 10.0.0.1" }))).toBe(
      "198.51.100.5",
    );
  });

  it("names nobody when no address reached us, rather than sharing one bucket", () => {
    // A shared bucket would refuse the second honest caller and still not stop a flood.
    expect(rateLimitClientKey(headers({}))).toBeNull();
    expect(rateLimitClientKey(headers({ "cf-connecting-ip": "   " }))).toBeNull();
  });

  it("refuses only the request that crosses the allowance", () => {
    expect(rateLimitExceeded(5, 5)).toBe(false);
    expect(rateLimitExceeded(6, 5)).toBe(true);
  });
});

describe("spending the counter, against a real table", () => {
  it("allows six and refuses the seventh from one address", async () => {
    await freshDb();
    const answers: boolean[] = [];
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      const decision = await takeRateLimit(PROBE, "203.0.113.9");
      answers.push(decision.allowed);
    }
    expect(answers).toEqual([true, true, true, true, true, true, false]);
  });

  it("does not spend one caller's allowance on another", async () => {
    await freshDb();
    for (let attempt = 1; attempt <= 6; attempt += 1) await takeRateLimit(PROBE, "203.0.113.9");
    expect((await takeRateLimit(PROBE, "203.0.113.9")).allowed).toBe(false);
    // The stranger has not used anything.
    expect((await takeRateLimit(PROBE, "198.51.100.4")).allowed).toBe(true);
  });

  it("starts a fresh allowance once the window has run out", async () => {
    const { client } = await freshDb();
    for (let attempt = 1; attempt <= 6; attempt += 1) await takeRateLimit(PROBE, "203.0.113.9");
    expect((await takeRateLimit(PROBE, "203.0.113.9")).allowed).toBe(false);
    // The window ends: the same row is now spent, not the allowance.
    await client.execute(`UPDATE church_auth_throttle SET expires_at = 0`);
    expect((await takeRateLimit(PROBE, "203.0.113.9")).allowed).toBe(true);
  });

  it("keeps the address out of the table", async () => {
    const { client } = await freshDb();
    await takeRateLimit(PROBE, "203.0.113.9");
    const rows = await client.execute(`SELECT id FROM church_auth_throttle`);
    expect(rows.rows.length).toBe(1);
    expect(String(rows.rows[0]!["id"])).not.toContain("203.0.113.9");
  });

  it("keeps the counter unowned, so no tenant purge can delete it", async () => {
    const { client } = await freshDb();
    await takeRateLimit(PROBE, "203.0.113.9");
    const rows = await client.execute(`SELECT church_id FROM church_auth_throttle`);
    expect(rows.rows[0]!["church_id"]).toBeNull();
  });

  it("refuses, and says so plainly, when the counter cannot be read", async () => {
    vi.mocked(getDb).mockRejectedValue(new Error("database unreachable"));
    const decision = await takeRateLimit(PROBE, "203.0.113.9");
    // Fail closed: a broken counter must not become an open door.
    expect(decision).toEqual({ allowed: false, unavailable: true });
  });
});

describe("the API refusing a noisy caller", () => {
  async function call(headers: Record<string, string>) {
    const { apiApp } = await import("@/api/app");
    const request = new Request("https://api.coss.life/api/public/portal-requests", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: "{}",
    });
    return apiApp.fetch(request);
  }

  it("refuses the sixth application form from one address with a plain sentence", async () => {
    await freshDb();
    const statuses: number[] = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      statuses.push((await call({ "cf-connecting-ip": "203.0.113.9" })).status);
    }
    // Five get as far as the route's own answer; the sixth never reaches it.
    expect(statuses.slice(0, 5).every((status) => status !== 429)).toBe(true);
    expect(statuses[5]).toBe(429);
    const refused = await call({ "cf-connecting-ip": "203.0.113.9" });
    expect(refused.status).toBe(429);
    expect((await refused.json()) as { error: string }).toEqual({ error: RATE_LIMIT_MESSAGE });
    expect(refused.headers.get("retry-after")).toBe("3600");
  });

  it("does not count a caller it cannot name, so a local run still works", async () => {
    await freshDb();
    const statuses: number[] = [];
    for (let attempt = 1; attempt <= 8; attempt += 1) statuses.push((await call({})).status);
    expect(statuses.includes(429)).toBe(false);
    expect(vi.mocked(getDb)).not.toHaveBeenCalled();
  });

  it("answers 503, not 429, when the counter itself is broken", async () => {
    vi.mocked(getDb).mockRejectedValue(new Error("database unreachable"));
    const response = await call({ "cf-connecting-ip": "203.0.113.9" });
    expect(response.status).toBe(503);
    expect((await response.json()) as { error: string }).toEqual({
      error: RATE_LIMIT_UNAVAILABLE_MESSAGE,
    });
  });
});
