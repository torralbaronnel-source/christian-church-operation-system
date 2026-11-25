import { describe, expect, it } from "vitest";
import {
  RESERVED_SLUGS,
  churchCreatePayload,
  normalizeSlug,
  slugVerdict,
  type NewChurchDraft,
} from "@/lib/church-directory";
import { moduleCatalog } from "@/lib/roles-directory";
import { buildChurchWelcomeEmail } from "@/lib/email-templates";
import {
  provisionStepMarks,
  skippedStep,
  stepsNeedingAttention,
  stepsSummary,
  stepsWarning,
  type ProvisionStep,
} from "@/lib/provisioning-steps";

// The console's provisioning rules. These are pure, so they are checked here
// rather than through a browser: a bad address or a dropped field is the kind of
// mistake that only shows up after a church already exists.

function draft(overrides: Partial<NewChurchDraft> = {}): NewChurchDraft {
  return {
    name: "Grace Community Church",
    slug: "grace",
    legalName: "",
    country: "Philippines",
    adminName: "",
    adminEmail: "",
    adminTitle: "Senior Pastor",
    modules: moduleCatalog.map((m) => m.id),
    ...overrides,
  };
}

describe("church address rules", () => {
  it("accepts a plain address and normalises what it is given", () => {
    expect(slugVerdict("grace").ok).toBe(true);
    expect(slugVerdict("Grace Community").ok).toBe(true);
    expect(normalizeSlug("Grace Community")).toBe("grace-community");
  });

  it("refuses an empty address", () => {
    const verdict = slugVerdict("   ");
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toMatch(/enter a church address/i);
  });

  it("refuses an address shorter than two characters", () => {
    expect(slugVerdict("g").ok).toBe(false);
  });

  it("refuses an address longer than forty characters", () => {
    const verdict = slugVerdict("a".repeat(41));
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toMatch(/40 characters or fewer/i);
  });

  it("refuses every address the platform already uses", () => {
    for (const slug of RESERVED_SLUGS) {
      const verdict = slugVerdict(slug);
      expect(verdict.ok, `${slug} should be reserved`).toBe(false);
    }
    // The three that would shadow live infrastructure if a tenant took them.
    for (const slug of ["api", "files", "edge"]) {
      expect(slugVerdict(slug).message).toMatch(/belongs to the platform/i);
    }
  });

  it("refuses an address another church already has", () => {
    const verdict = slugVerdict("Grace", ["grace", "gnccc"]);
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toMatch(/already uses that address/i);
    // Matching ignores case and decoration, exactly as the database does.
    expect(slugVerdict("GNCCC", ["gnccc"]).ok).toBe(false);
  });
});

describe("provisioning payload", () => {
  it("sends the module list the API actually reads", () => {
    const payload = churchCreatePayload(draft({ modules: ["membership", "finance"] }));
    expect(payload.enabledModules).toEqual(["membership", "finance"]);
    // The flat name the wizard uses must not survive into the request body.
    expect(payload).not.toHaveProperty("modules");
  });

  it("groups the first admin the way the API expects", () => {
    const payload = churchCreatePayload(
      draft({ adminName: "  Ptr. Juan Dela Cruz  ", adminEmail: " JUAN@GraceChurch.PH " }),
    );
    expect(payload.admin).toEqual({
      fullName: "Ptr. Juan Dela Cruz",
      email: "juan@gracechurch.ph",
      title: "Senior Pastor",
    });
    expect(payload).not.toHaveProperty("adminName");
    expect(payload).not.toHaveProperty("adminEmail");
  });

  it("leaves the admin out when only one half was filled in", () => {
    expect(churchCreatePayload(draft({ adminName: "Juan" })).admin).toBeUndefined();
    expect(churchCreatePayload(draft({ adminEmail: "juan@church.ph" })).admin).toBeUndefined();
  });

  it("derives the address from the name when none was typed", () => {
    const payload = churchCreatePayload(draft({ name: "Goodnews Christian Community", slug: "" }));
    expect(payload.slug).toBe("goodnews-christian-community");
  });

  it("omits blank optional fields instead of sending empty strings", () => {
    const payload = churchCreatePayload(draft({ legalName: "  ", country: "" }));
    expect(payload).not.toHaveProperty("legalName");
    expect(payload).not.toHaveProperty("country");
    expect(payload.name).toBe("Grace Community Church");
  });
});

// Provisioning is five systems in a row, and each one can fail on its own.
const steps: ProvisionStep[] = [
  { id: "database", label: "Church record", status: "ok", detail: "cch_grace_01 saved." },
  { id: "roles", label: "Baseline roles", status: "ok", detail: "6 roles with 84 permissions." },
  {
    id: "welcome-email",
    label: "Welcome email",
    status: "warning",
    detail: "not sent — Email is not configured.",
  },
];

describe("the provisioning report", () => {
  it("stays quiet when every step succeeded", () => {
    const clean = steps.filter((step) => step.status === "ok");
    expect(stepsWarning(clean)).toBeUndefined();
    expect(stepsNeedingAttention(clean)).toHaveLength(0);
  });

  it("names each step that fell short, so the console says what to retry", () => {
    const warning = stepsWarning(steps);
    expect(warning).toContain("Welcome email");
    expect(warning).toContain("not sent");
    // A failed WorkOS invitation must not hide a second failure.
    const both = [...steps, { ...steps[2]!, id: "workos-invitation" as const, label: "Admin invitation" }];
    expect(stepsNeedingAttention(both)).toHaveLength(2);
  });

  it("counts what is done against the whole list", () => {
    expect(stepsSummary(steps)).toEqual({ ok: 2, total: 3 });
  });

  it("keeps a skipped step visible, but does not call it a failure", () => {
    const step = skippedStep("welcome-email", "Welcome email", "skipped — no address.");
    expect(step.status).toBe("skipped");
    expect(stepsNeedingAttention([step])).toHaveLength(0);
    expect(stepsWarning([step])).toBeUndefined();
    expect(provisionStepMarks.skipped).toBe("–");
  });
});

function welcome(overrides: Partial<Parameters<typeof buildChurchWelcomeEmail>[0]> = {}) {
  return buildChurchWelcomeEmail({
    churchName: "Goodnews Christian Community Church",
    adminName: "Ptr. Juan Dela Cruz",
    adminEmail: "juan@gnccc.org",
    portalUrl: "https://gnccc.coss.life",
    invitationSent: true,
    rolesCreated: 6,
    modulesEnabled: 8,
    supportUrl: "support@coss.life",
    ...overrides,
  });
}

describe("the welcome email", () => {
  it("carries the portal address, since a new church has no other way to learn it", () => {
    const html = welcome();
    expect(html).toContain("https://gnccc.coss.life");
    expect(html).toContain("Open the church portal");
  });

  it("says what is already set up, with the real counts", () => {
    const html = welcome();
    expect(html).toContain("Cash on hand");
    expect(html).toContain("Bank account");
    expect(html).toContain(">6<");
    expect(html).toContain(">8<");
  });

  it("mentions the invitation only when one was actually sent", () => {
    expect(welcome()).toMatch(/separate invitation/);
    const without = welcome({ invitationSent: false });
    expect(without).not.toMatch(/separate invitation/);
    expect(without).toContain("Sign in at the address above");
  });

  it("escapes a church name instead of letting it break the message", () => {
    const html = welcome({ churchName: "Grace <script>alert(1)</script>" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
