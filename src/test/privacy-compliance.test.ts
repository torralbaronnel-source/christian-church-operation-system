import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  breachSteps,
  consentTypeIds,
  guestPrivacyNotice,
  isConsentType,
  isMaskedContact,
  maskAmount,
  maskEmail,
  maskPhone,
  mayReadUnmaskedContacts,
  needsExportAlert,
  platformCapabilities,
  privacyNotice,
  redactMemberForViewer,
  retentionRules,
  type RedactCapabilities,
} from "@/features/privacy/privacy-directory";

// The privacy suite's rules, and the fact that every endpoint refuses a stranger
// before it can read a single row.
//
// No database is touched here. The rules are pure functions, and each API call
// below is refused by the session guard first — which is the order that matters:
// a caller must be told to sign in, not told which field they filled in wrongly.

vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

let cached: Awaited<typeof app> | undefined;

/** One call on the API, inside a real request context, as the app makes it. */
async function call(path: string, method: "GET" | "POST", body?: unknown) {
  const api = cached ?? (cached = await app);
  const request = new Request(`https://api.coss.life${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

// Assemble the API once, before any test is timed, so the cost of importing the
// whole app does not land inside the first endpoint test's 5-second budget and
// time out under a full-suite run.
beforeAll(async () => {
  cached = await app;
}, 30_000);

const full: RedactCapabilities = { contacts: true, demographics: true, pastoral: true };
const none: RedactCapabilities = { contacts: false, demographics: false, pastoral: false };

function member() {
  return {
    id: "mem_yesteam_001",
    firstName: "Joyful",
    lastName: "Papilla",
    phone: "09171234567",
    email: "joy@gmail.com",
    homeAddress: "12 Sampaguita St, Quezon City",
    socialMedia: "fb.com/joy",
    emergencyContact: "Maria Papilla",
    emergencyPhone: "09189998888",
    birthday: "1994-03-02",
    civilStatus: "married",
    familyNotes: "Husband away for work.",
    pastoralNotes: "Grieving a loss; follow up after Sunday.",
  };
}

describe("masking a detail instead of hiding it", () => {
  it("keeps a phone recognisable to its owner but useless to a harvester", () => {
    expect(maskPhone("09171234567")).toBe("0917-***-4567");
    expect(maskPhone("+63 917 123 4567")).toBe("6391-***-4567");
    // Too short to mask safely, so nothing of it is shown.
    expect(maskPhone("12345")).toBe("***");
    // A nine-digit number is not a Philippine mobile, so it is hidden outright.
    expect(maskPhone("917123456")).toBe("***");
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone("   ")).toBeNull();
  });

  it("keeps the domain of an email and hides the person", () => {
    expect(maskEmail("joy@gmail.com")).toBe("j**@gmail.com");
    expect(maskEmail("a@b.ph")).toBe("a*@b.ph");
    expect(maskEmail("not-an-email")).toBe("***");
    expect(maskEmail("")).toBeNull();
  });

  it("prints money as an amount nobody can read", () => {
    expect(maskAmount()).toBe("₱ ***.**");
  });
});

describe("who may read a contact detail unmasked", () => {
  it("lets the seats that answer a pastoral call see the real number", () => {
    for (const role of ["church-admin", "senior-pastor", "associate-pastor"])
      expect(mayReadUnmaskedContacts(role)).toBe(true);
  });

  it("keeps the roster visible but the numbers masked for everyone else", () => {
    for (const role of ["ministry-leader", "usher", "member", "finance-officer"])
      expect(mayReadUnmaskedContacts(role)).toBe(false);
    // Nothing usable: signed out, unknown, or a missing role reads nothing raw.
    expect(mayReadUnmaskedContacts(null)).toBe(false);
    expect(mayReadUnmaskedContacts(undefined)).toBe(false);
    expect(mayReadUnmaskedContacts("")).toBe(false);
  });

  it("matches a role name the database stored in a different case", () => {
    expect(mayReadUnmaskedContacts(" Senior-Pastor ")).toBe(true);
  });
});

describe("the three visibility tiers", () => {
  it("shows everything to a reader who holds all three grants", () => {
    const seen = redactMemberForViewer(member(), full);
    expect(seen.phone).toBe("09171234567");
    expect(seen.email).toBe("joy@gmail.com");
    // A raw value the screen may turn into a working call link.
    expect(isMaskedContact(seen.phone)).toBe(false);
    expect(isMaskedContact(seen.email)).toBe(false);
    expect(seen.homeAddress).toBe("12 Sampaguita St, Quezon City");
    expect(seen.birthday).toBe("1994-03-02");
    expect(seen.pastoralNotes).toContain("Grieving");
  });

  it("masks contact details for a reader without them, and keeps the public fields", () => {
    const seen = redactMemberForViewer(member(), none);
    expect(seen.phone).toBe("0917-***-4567");
    expect(seen.email).toBe("j**@gmail.com");
    expect(seen.homeAddress).toBeNull();
    expect(seen.socialMedia).toBeNull();
    expect(seen.emergencyPhone).toBe("0918-***-8888");
    // What the screen needs in order to draw plain text instead of a call button.
    expect(isMaskedContact(seen.phone)).toBe(true);
    expect(isMaskedContact(seen.email)).toBe(true);
    // The directory still shows who the person is.
    expect(seen.firstName).toBe("Joyful");
    expect(seen.lastName).toBe("Papilla");
  });

  it("hides the demographics a plain reader has no business seeing", () => {
    const seen = redactMemberForViewer(member(), { contacts: true, demographics: false, pastoral: false });
    expect(seen.birthday).toBeNull();
    expect(seen.civilStatus).toBeNull();
    expect(seen.familyNotes).toBeNull();
    expect(seen.emergencyContact).toBeNull();
    // Contacts are held, so they survive.
    expect(seen.phone).toBe("09171234567");
  });

  it("never sends a confidential note over the wire", () => {
    const seen = redactMemberForViewer(member(), { contacts: true, demographics: true, pastoral: false });
    // Blanking would still ship an empty string; the key has to be gone.
    expect("pastoralNotes" in seen).toBe(false);
    expect(JSON.stringify(seen)).not.toContain("Grieving");
  });

  it("leaves the record untouched when nothing is withheld", () => {
    const original = member();
    const seen = redactMemberForViewer(original, full);
    expect(seen).toEqual(original);
    // A redaction must never edit the row it was given.
    expect(original.pastoralNotes).toContain("Grieving");
  });
});

describe("consent wording", () => {
  it("names the church as the controller and the law that gives the rights", () => {
    const notice = privacyNotice("YesTeam Manila");
    expect(notice).toContain("YesTeam Manila");
    expect(notice).toContain("RA 10173");
    expect(notice).toContain("correct");
    expect(notice).toContain("erased");
  });

  it("falls back to plain words rather than an empty name", () => {
    expect(privacyNotice("   ")).toContain("this church");
    expect(guestPrivacyNotice("")).toContain("this church");
  });

  it("knows its own consent types and refuses an invented one", () => {
    expect(consentTypeIds).toContain("media_release");
    expect(isConsentType("media_release")).toBe(true);
    expect(isConsentType("everything")).toBe(false);
  });
});

describe("retention", () => {
  it("keeps an active member and drops a visitor name after a year", () => {
    const active = retentionRules.find((rule) => rule.id === "active_members");
    const visitor = retentionRules.find((rule) => rule.id === "visitor_checkins");
    expect(active?.months).toBeNull();
    expect(visitor?.months).toBe(12);
  });

  it("holds financial records for the seven-year audit period", () => {
    expect(retentionRules.find((rule) => rule.id === "financial_records")?.months).toBe(84);
  });

  it("archives nothing without saying what it will do", () => {
    for (const rule of retentionRules) {
      expect(rule.action.length).toBeGreaterThan(10);
    }
  });
});

describe("the incident drill", () => {
  it("starts with containment, because a live key makes every later step pointless", () => {
    expect(breachSteps[0]?.id).toBe("contain");
    expect(breachSteps).toHaveLength(6);
    expect(breachSteps.map((step) => step.id)).toContain("notify_npc");
  });

  it("alerts on an export bigger than fifty people, and not at fifty", () => {
    expect(needsExportAlert(50)).toBe(false);
    expect(needsExportAlert(51)).toBe(true);
  });
});

describe("every privacy endpoint turns a stranger away", () => {
  const posts: { path: string; body?: unknown }[] = [
    { path: "/api/privacy/consent", body: { consentType: "media_release" } },
    { path: "/api/privacy/consent-state", body: { memberId: "mem_1" } },
    { path: "/api/privacy/my-consent", body: {} },
    { path: "/api/privacy/export", body: { memberId: "mem_1" } },
    { path: "/api/privacy/requests", body: { requestType: "erasure" } },
    { path: "/api/privacy/requests/list", body: {} },
    { path: "/api/privacy/requests/decide", body: { requestId: "dpr_1", status: "approved" } },
    { path: "/api/privacy/access-log", body: {} },
    { path: "/api/privacy/retention", body: {} },
    { path: "/api/privacy/officer", body: {} },
    { path: "/api/privacy/officer/save", body: { dpoName: "Someone", dpoEmail: "dpo@church.ph" } },
    { path: "/api/privacy/breach", body: { note: "A laptop was left behind at a cafe." } },
  ];

  for (const endpoint of posts) {
    it(`refuses ${endpoint.path} without a session`, async () => {
      const response = await call(endpoint.path, "POST", endpoint.body ?? {});
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error: string };
      expect(body.error).toMatch(/sign/i);
    });
  }

  it("refuses the guarded file link without a session", async () => {
    const response = await call(
      "/api/privacy/file?key=churches/cch_yesteam_03/documents/secret.pdf",
      "GET",
    );
    expect(response.status).toBe(401);
  });

  it("tells a stranger to sign in before finding fault with the form", async () => {
    // No consent type, no member: the guard still answers first.
    const response = await call("/api/privacy/consent", "POST", {});
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: string };
    expect(body.error).not.toMatch(/consent type/i);
  });
});

// A platform session carries a platform tier slug rather than a church seat, so it
// used to fall through to church permissions and the operator saw masked numbers in
// the churches they run. These lock the answer to the tier itself: staff are never
// masked, and a missing tier is never a promotion.
describe("what a platform session may see", () => {
  const full: RedactCapabilities = { contacts: true, demographics: true, pastoral: true };
  const nothing: RedactCapabilities = { contacts: false, demographics: false, pastoral: false };

  it.each(["owner", "admin", "moderator"]) (
    "never masks platform staff (%s)",
    (tier) => {
      expect(platformCapabilities(tier)).toEqual(full);
    },
  );

  it("accepts a tier however it is written", () => {
    expect(platformCapabilities(" OWNER ")).toEqual(full);
    expect(platformCapabilities("Admin")).toEqual(full);
  });

  it("sends nothing raw when no tier is given", () => {
    expect(platformCapabilities(null)).toEqual(nothing);
    expect(platformCapabilities("")).toEqual(nothing);
    expect(platformCapabilities("intern")).toEqual(nothing);
  });

  it.each(["owner", "admin", "moderator"]) (
    "hands platform staff (%s) a real record, not a masked one",
    (tier) => {
      const seen = redactMemberForViewer(
        { phone: "09751530359", email: "papillajoyful@gmail.com" },
        platformCapabilities(tier),
      );
      expect(seen.phone).toBe("09751530359");
      expect(seen.email).toBe("papillajoyful@gmail.com");
    },
  );
});
