import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  agreementLine,
  displayNameFor,
  maskedRequesterName,
  prayerCounts,
  prayerSheetText,
  publicWallRows,
  screenPrayerText,
  sortForTab,
  tabOfTier,
  tierGuard,
  tierOfTab,
  type PrayerRecord,
} from "@/features/prayer/prayer-directory";

// Prayer requests: the rules that keep three walls apart, and the two doors on
// `ccos-api` — the public one on a church website, and the portal one that must
// refuse a stranger.
//
// No database is touched. The wall rules are pure functions, and every API call
// here is refused before a query could run: by the schema for a public submission,
// by the session guard for every portal route.

vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

function request(overrides: Partial<PrayerRecord> = {}): PrayerRecord {
  return {
    id: "prq_1",
    churchId: "cch_yesteam_03",
    requesterName: "Joyful Papilla",
    isAnonymous: false,
    submissionSource: "portal",
    title: "Healing for my mother",
    description: "Please pray for steady hands on the doctors this Friday.",
    category: "healing",
    confidentiality: "public",
    urgency: "normal",
    status: "active",
    isApproved: true,
    prayerCount: 3,
    createdAt: "2026-12-19 08:00:00",
    updatedAt: "2026-12-19 08:00:00",
    ...overrides,
  };
}

describe("the three walls", () => {
  it("keeps the wall and the tab it is shown on in step", () => {
    expect(tierOfTab("public")).toBe("public");
    expect(tierOfTab("intercessory")).toBe("intercessory");
    // The vault is called `pastors` in the URL and `pastoral` in the database.
    expect(tierOfTab("pastors")).toBe("pastoral");
    expect(tabOfTier("pastoral")).toBe("pastors");
    expect(tabOfTier("public")).toBe("public");
  });

  it("asks for the permission that belongs to each wall", () => {
    // A member with plain read access may open the public wall…
    expect(tierGuard("public")).toEqual({ resource: "prayer", action: "read" });
    // …but the warriors and the vault name their own resource, so one can be
    // granted without the other.
    expect(tierGuard("intercessory").resource).toBe("prayer.intercessory");
    expect(tierGuard("pastoral").resource).toBe("prayer.pastoral");
  });

  it("hides a name on the two open walls and shows it in the vault", () => {
    const hidden = request({ isAnonymous: true });
    expect(displayNameFor(hidden, "public")).toBe(maskedRequesterName);
    expect(displayNameFor(hidden, "intercessory")).toBe(maskedRequesterName);
    // A crisis needs somebody to call, so the pastors see the real name.
    expect(displayNameFor(hidden, "pastoral")).toBe("Joyful Papilla");
    expect(displayNameFor(request(), "public")).toBe("Joyful Papilla");
  });

  it("counts each wall separately", () => {
    const counts = prayerCounts([
      request(),
      request({ id: "prq_2" }),
      request({ id: "prq_3", confidentiality: "intercessory" }),
      request({ id: "prq_4", confidentiality: "pastoral" }),
    ]);
    expect(counts).toEqual({ public: 2, intercessory: 1, pastors: 1 });
  });
});

describe("what the public wall may show", () => {
  it("never shows another wall, a held request, or an archived one", () => {
    const rows = publicWallRows([
      request({ id: "ok" }),
      request({ id: "intercessory", confidentiality: "intercessory" }),
      request({ id: "pastoral", confidentiality: "pastoral" }),
      request({ id: "held", isApproved: false }),
      request({ id: "archived", status: "archived" }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["ok"]);
  });

  it("masks an anonymous name on the way out", () => {
    const rows = publicWallRows([request({ isAnonymous: true })]);
    expect(rows[0]?.requesterName).toBe(maskedRequesterName);
  });

  it("puts the urgent and the active first", () => {
    const sorted = sortForTab([
      request({ id: "answered", status: "answered" }),
      request({ id: "calm" }),
      request({ id: "crisis", urgency: "critical" }),
    ]);
    expect(sorted.map((row) => row.id)).toEqual(["crisis", "calm", "answered"]);
  });
});

describe("screening a public request", () => {
  it("lets an ordinary need straight onto the wall", () => {
    expect(screenPrayerText("Please pray for my mother's surgery on Friday.").approved).toBe(true);
  });

  it("holds a request that carries an insult, and says why", () => {
    const verdict = screenPrayerText("Pray for that stupid doctor to get it right.");
    expect(verdict.approved).toBe(false);
    expect(verdict.reason ?? "").toMatch(/staff member/i);
  });

  it("does not trip on a word that merely contains a screened one", () => {
    // "assumption" holds "sumption", and the check matches whole words only.
    expect(screenPrayerText("Pray for wisdom in this assumption.").approved).toBe(true);
  });
});

describe("the weekly prayer sheet", () => {
  it("carries the two open walls and leaves the vault out", () => {
    const text = prayerSheetText(
      [
        request({ id: "a", title: "Healing for mother" }),
        request({ id: "b", title: "Work provision", confidentiality: "intercessory" }),
        request({ id: "c", title: "Marriage crisis", confidentiality: "pastoral" }),
      ],
      "Youth and Empowered Soulwinning Team",
      "19 December 2026",
    );
    expect(text).toContain("Healing for mother");
    expect(text).toContain("Work provision");
    expect(text).not.toContain("Marriage crisis");
    expect(text).toContain("Youth and Empowered Soulwinning Team");
  });

  it("leaves out contact details, because the sheet is printed and left on a table", () => {
    const text = prayerSheetText(
      [request({ requesterPhone: "09171234567", requesterEmail: "joyful@example.com" })],
      "YesTeam",
      "19 December 2026",
    );
    expect(text).not.toContain("09171234567");
    expect(text).not.toContain("joyful@example.com");
  });

  it("masks an anonymous name on the sheet", () => {
    const text = prayerSheetText([request({ isAnonymous: true })], "YesTeam", "19 December 2026");
    expect(text).toContain(maskedRequesterName);
    expect(text).not.toContain("Joyful Papilla");
  });

  it("says so plainly when nothing is waiting", () => {
    expect(prayerSheetText([], "YesTeam", "19 December 2026")).toMatch(/No requests are waiting/);
  });
});

describe("the agreement line", () => {
  it("counts the reader once, not twice", () => {
    expect(agreementLine(0)).toMatch(/Be the first/);
    expect(agreementLine(1)).toBe("You and 1 other stood in agreement.");
    expect(agreementLine(38)).toBe("You and 37 others stood in agreement.");
  });
});

describe("the portal routes", () => {
  it("refuses a stranger on every wall", async () => {
    for (const tab of ["public", "intercessory", "pastors"]) {
      const response = await call("/api/prayer/list", { tab });
      expect(response.status).toBe(401);
    }
  });

  it("refuses a stranger before it reads a word of the form", async () => {
    const response = await call("/api/prayer/submit", { title: "x" });
    expect(response.status).toBe(401);
  });

  it("refuses a stranger the pastors' note and the sheet", async () => {
    expect((await call("/api/prayer/pastoral-note", { id: "prq_1", notes: "x" })).status).toBe(401);
    expect((await call("/api/prayer/sheet", {})).status).toBe(401);
  });
});

describe("the public prayer form", () => {
  it("asks for a name before it looks anything up", async () => {
    const missing = await call("/api/public/churches/yesteam/prayer-requests", {
      title: "Healing",
      description: "Please pray for my mother this Friday.",
    });
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toMatch(/your name is required/i);

    const tooShort = await call("/api/public/churches/yesteam/prayer-requests", {
      requesterName: "J",
      title: "Healing",
      description: "Please pray for my mother this Friday.",
    });
    expect(tooShort.status).toBe(400);
    expect(((await tooShort.json()) as { error: string }).error).toMatch(/your name is required/i);
  });

  it("asks for a sentence, not a word", async () => {
    const response = await call("/api/public/churches/yesteam/prayer-requests", {
      requesterName: "Juan dela Cruz",
      title: "Sick",
      description: "pray",
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(/at least a sentence/i);
  });

  it("refuses a submission that filled the hidden bot field", async () => {
    const response = await call("/api/public/churches/yesteam/prayer-requests", {
      requesterName: "Bot",
      title: "Cheap watches for sale",
      description: "Buy from our shop today, many designs available.",
      website: "https://spam.example",
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(/automated/i);
  });

  it("answers a church address it does not know", async () => {
    const response = await call("/api/public/churches/no-such-church/prayer-wall", {});
    // The wall for an unknown address is refused rather than opened empty.
    expect([404, 400]).toContain(response.status);
  });
});

/** Call the real worker app, the way the browser does. */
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
