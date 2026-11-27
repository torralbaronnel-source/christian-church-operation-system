import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getDb } from "@/lib/db.server";
import {
  CONSENT_BANNER_VERSION,
  CONSENT_STORAGE_KEY,
  CONSENT_SUBJECT_KEY,
  analyticsAllowed,
  defaultConsent,
  getCookieConsent,
  hasCookieConsent,
  marketingAllowed,
  readStoredConsent,
  saveCookieConsent,
} from "@/lib/cookie-consent";
import { normaliseDecidedAt, recordCookieConsent } from "@/features/privacy/cookie-consent.server";
import { publicConsentApi } from "@/api/public-consent.server";

// The cookie banner makes two promises, and both are checked here rather than
// trusted: nothing optional runs before the visitor chooses, and the choice is
// written down somewhere it can be produced months later.
//
// The first half is pure and needs no database. The second half is about rows,
// so it runs against a real one.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));

const NOW = new Date("2026-03-14T09:30:00.000Z");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ stored: true }), { status: 200 })),
  );
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("nothing optional runs before the visitor chooses", () => {
  it("starts every optional category switched off", () => {
    expect(defaultConsent).toEqual({
      necessary: true,
      functional: false,
      analytics: false,
      marketing: false,
    });
  });

  it("treats a browser that has never answered as unanswered, not as a refusal", () => {
    // The banner's whole trigger. If this said "already answered", nobody would
    // ever be asked; if a refusal looked the same as nothing, we would ask a
    // person who already declined over and over.
    expect(hasCookieConsent()).toBe(false);
    expect(readStoredConsent()).toBeNull();
    expect(getCookieConsent()).toEqual(defaultConsent);
    expect(analyticsAllowed()).toBe(false);
    expect(marketingAllowed()).toBe(false);
  });

  it("does not mistake junk in storage for a choice", () => {
    localStorage.setItem(CONSENT_STORAGE_KEY, "not json at all");
    expect(hasCookieConsent()).toBe(false);
    expect(getCookieConsent()).toEqual(defaultConsent);
  });
});

describe("a choice is stored with what makes it checkable", () => {
  it("records an acceptance with its version, its time and a browser key", () => {
    const stored = saveCookieConsent({ functional: true, analytics: true, marketing: true }, "accept_all");
    expect(stored.decision).toBe("accept_all");
    expect(stored.version).toBe(CONSENT_BANNER_VERSION);
    expect(Number.isNaN(new Date(stored.decidedAt).getTime())).toBe(false);
    expect(stored.subjectKey.length).toBeGreaterThan(7);
    expect(analyticsAllowed()).toBe(true);
    expect(hasCookieConsent()).toBe(true);
  });

  it("records a refusal as a refusal, and applies it at once", () => {
    saveCookieConsent({ functional: true, analytics: true, marketing: true }, "accept_all");
    expect(analyticsAllowed()).toBe(true);

    saveCookieConsent({ functional: false, analytics: false, marketing: false }, "decline_all");
    expect(analyticsAllowed()).toBe(false);
    expect(marketingAllowed()).toBe(false);
    expect(readStoredConsent()?.decision).toBe("decline_all");
  });

  it("keeps one browser key across choices, so a change of mind is one history", () => {
    const first = saveCookieConsent({ functional: false, analytics: false, marketing: false }, "decline_all");
    const second = saveCookieConsent({ functional: true, analytics: true, marketing: false }, "custom");
    expect(second.subjectKey).toBe(first.subjectKey);
    expect(localStorage.getItem(CONSENT_SUBJECT_KEY)).toBe(first.subjectKey);
  });

  it("repairs a browser that reports garbage instead of a key", () => {
    localStorage.setItem(CONSENT_SUBJECT_KEY, "");
    const stored = saveCookieConsent({ functional: true, analytics: false, marketing: false }, "custom");
    expect(stored.subjectKey.length).toBeGreaterThan(7);
  });

  it("honours an older saved choice instead of asking again", () => {
    // A person who answered under earlier wording must not be re-prompted on
    // every page load — that is the behaviour that gets banners blocked.
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ functional: true, analytics: false }));
    expect(hasCookieConsent()).toBe(true);
    const stored = readStoredConsent();
    expect(stored?.functional).toBe(true);
    expect(stored?.analytics).toBe(false);
    // A category that did not exist then is not assumed to be allowed.
    expect(stored?.marketing).toBe(false);
    expect(stored?.version).toBe("2025.1");
  });
});

describe("the browser clock is never trusted as evidence", () => {
  it("keeps a real timestamp", () => {
    expect(normaliseDecidedAt("2026-03-14T09:30:00.000Z", NOW)).toBe("2026-03-14T09:30:00.000Z");
  });

  it("replaces a clock set to nonsense with our own", () => {
    expect(normaliseDecidedAt("the day before yesterday", NOW)).toBe(NOW.toISOString());
    expect(normaliseDecidedAt("1999-01-01T00:00:00.000Z", NOW)).toBe("1999-01-01T00:00:00.000Z");
  });

  it("falls back to our own clock when nothing was sent", () => {
    expect(normaliseDecidedAt(undefined, NOW)).toBe(NOW.toISOString());
  });
});

/* ─────────────────────────────────────── the record, in a real database ─── */

let client: Client;

const DDL = `CREATE TABLE cookie_consent_records (
  id TEXT PRIMARY KEY,
  subject_key TEXT NOT NULL,
  banner_version TEXT NOT NULL,
  decision TEXT NOT NULL,
  functional INTEGER NOT NULL DEFAULT 0,
  analytics INTEGER NOT NULL DEFAULT 0,
  marketing INTEGER NOT NULL DEFAULT 0,
  site_host TEXT,
  decided_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (current_timestamp)
)`;
const UNIQUE = `CREATE UNIQUE INDEX cookie_consent_subject_idx
  ON cookie_consent_records (subject_key, banner_version, decided_at)`;

const input = {
  subjectKey: "subject-key-0001",
  bannerVersion: CONSENT_BANNER_VERSION,
  decision: "decline_all" as const,
  functional: false,
  analytics: false,
  marketing: false,
  decidedAt: "2026-03-14T09:30:00.000Z",
  siteHost: "coss.life",
};

async function rows() {
  const answer = await client.execute("SELECT * FROM cookie_consent_records ORDER BY decided_at");
  return answer.rows as Record<string, unknown>[];
}

describe("the choice is written down where it can be produced later", () => {
  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client);
    await db.run(DDL);
    await db.run(UNIQUE);
    vi.mocked(getDb).mockResolvedValue(db as never);
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  it("stores a refusal as three zeros rather than as nothing", async () => {
    const result = await recordCookieConsent(input);
    expect(result.stored).toBe(true);
    const [row] = await rows();
    expect(row).toMatchObject({
      subject_key: "subject-key-0001",
      decision: "decline_all",
      functional: 0,
      analytics: 0,
      marketing: 0,
      site_host: "coss.life",
    });
  });

  it("keeps a change of mind as a second row instead of rewriting the first", async () => {
    await recordCookieConsent(input);
    await recordCookieConsent({
      ...input,
      decision: "accept_all",
      functional: true,
      analytics: true,
      marketing: true,
      decidedAt: "2026-06-01T08:00:00.000Z",
    });
    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored[0]?.["decision"]).toBe("decline_all");
    expect(stored[1]?.["decision"]).toBe("accept_all");
    // The history is the point: the March refusal is still readable in June.
    expect(stored[1]?.["marketing"]).toBe(1);
  });

  it("absorbs a double-click at the same moment", async () => {
    const first = await recordCookieConsent(input);
    const second = await recordCookieConsent(input);
    expect(first.stored).toBe(true);
    expect(second.stored).toBe(false);
    expect(await rows()).toHaveLength(1);
  });

  it("does not store who the visitor was", async () => {
    await recordCookieConsent(input);
    const columns = await client.execute("PRAGMA table_info(cookie_consent_records)");
    const names = columns.rows.map((row) => String(row["name"]));
    // The proof does not need an address or a browser string, and storing them
    // would turn a consent record into a surveillance record.
    expect(names).not.toContain("ip_address");
    expect(names).not.toContain("user_agent");
    expect(names).toContain("subject_key");
  });
});

/* ────────────────────────────────────────────────────── the public route ─── */

describe("the route a banner actually calls", () => {
  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    const db = drizzle(client);
    await db.run(DDL);
    await db.run(UNIQUE);
    vi.mocked(getDb).mockResolvedValue(db as never);
  });

  afterEach(() => {
    client.close();
    vi.clearAllMocks();
  });

  const post = (body: unknown) =>
    publicConsentApi.request("/", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://coss.life" },
      body: JSON.stringify(body),
    });

  it("stores a choice from somebody with no account, naming the site it came from", async () => {
    const response = await post({
      subjectKey: "subject-key-0002",
      bannerVersion: CONSENT_BANNER_VERSION,
      decision: "accept_all",
      functional: true,
      analytics: true,
      marketing: true,
      decidedAt: "2026-03-14T09:30:00.000Z",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stored: true });
    const [row] = await rows();
    expect(row?.["site_host"]).toBe("coss.life");
    expect(row?.["analytics"]).toBe(1);
  });

  it("refuses a decision that is not one of the three", async () => {
    const response = await post({
      subjectKey: "subject-key-0003",
      bannerVersion: CONSENT_BANNER_VERSION,
      decision: "maybe",
      functional: false,
      analytics: false,
      marketing: false,
    });
    expect(response.status).toBe(400);
  });

  it("refuses a body with no browser key to file it under", async () => {
    const response = await post({
      bannerVersion: CONSENT_BANNER_VERSION,
      decision: "decline_all",
      functional: false,
      analytics: false,
      marketing: false,
    });
    expect(response.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });
});
