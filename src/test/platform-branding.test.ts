import { describe, expect, it } from "vitest";
import {
  auditChurchBrand,
  auditSummary,
  defaultPlatformBranding,
  masterPresets,
  presetById,
  toPlatformBranding,
} from "@/features/platform-branding/platform-branding-directory";

// The rules the console's branding cockpit relies on: a preset is a whole look,
// an audit score means something specific, and a stored row with a damaged value
// falls back to the platform default instead of painting an unreadable portal.

const church = {
  id: "cch_gnccc_01",
  name: "Grace New Covenant",
  slug: "gnccc",
  primaryColor: "#172B4D",
  accentColor: "#315EAB",
  sidebarStyle: "light",
  logoUrl: "https://files.example/logo.png",
  faviconUrl: "https://files.example/favicon.png",
  logoDarkUrl: null,
  brandingLocked: 0,
  appliedPresetId: "deep-navy",
};

describe("master presets", () => {
  it("offers seven presets, each with a unique id", () => {
    expect(masterPresets).toHaveLength(7);
    expect(new Set(masterPresets.map((preset) => preset.id)).size).toBe(7);
  });

  it("gives every preset the complete look, not only two colours", () => {
    for (const preset of masterPresets) {
      expect(preset.primary).toMatch(/^#[\da-f]{6}$/i);
      expect(preset.accent).toMatch(/^#[\da-f]{6}$/i);
      expect(["light", "brand", "dark"]).toContain(preset.sidebarStyle);
      expect(["compact", "standard", "rounded", "smooth"]).toContain(preset.borderRadius);
    }
  });

  it("finds a preset by id and reports nothing for an unknown one", () => {
    expect(presetById("deep-navy")?.name).toBe("Executive Grace");
    expect(presetById("nope")).toBeUndefined();
  });
});

describe("brand audit", () => {
  it("scores a complete brand 100 and passes WCAG AA on navy", () => {
    const audit = auditChurchBrand(church);
    expect(audit.score).toBe(100);
    expect(audit.isWcagPass).toBe(true);
    expect(audit.issues).toEqual([]);
    expect(audit.isLocked).toBe(false);
  });

  it("marks a pale primary colour as a contrast failure", () => {
    const audit = auditChurchBrand({ ...church, primaryColor: "#FDE047" });
    expect(audit.isWcagPass).toBe(false);
    expect(audit.score).toBe(70);
    expect(audit.issues[0]).toMatch(/Low primary contrast/);
  });

  it("names a non-hex colour as broken rather than scoring it silently", () => {
    const audit = auditChurchBrand({ ...church, primaryColor: "navy" });
    expect(audit.isWcagPass).toBe(false);
    expect(audit.issues[0]).toMatch(/not a #RRGGBB value/);
  });

  it("charges for a missing logo, favicon and dark logo on a dark sidebar", () => {
    const audit = auditChurchBrand({
      ...church,
      logoUrl: null,
      faviconUrl: null,
      sidebarStyle: "dark",
    });
    expect(audit.score).toBe(50);
    expect(audit.issues).toContain("Missing horizontal logo");
    expect(audit.issues).toContain("Missing custom favicon");
    expect(audit.issues).toContain("Dark sidebar selected without a dark-mode logo");
  });

  it("never scores below zero when every check fails", () => {
    const audit = auditChurchBrand({
      ...church,
      primaryColor: "navy",
      accentColor: "blue",
      logoUrl: null,
      faviconUrl: null,
      sidebarStyle: "dark",
    });
    // 100 − 30 (primary) − 10 (accent) − 25 (logo) − 15 (favicon) − 10 (dark mark) = 10.
    expect(audit.score).toBe(10);
    expect(audit.issues).toHaveLength(5);
  });

  it("reports the lock and the applied preset", () => {
    const audit = auditChurchBrand({ ...church, brandingLocked: 1, appliedPresetId: null });
    expect(audit.isLocked).toBe(true);
    expect(audit.appliedPresetId).toBe("custom");
  });
});

describe("audit summary", () => {
  it("counts healthy, failing and locked churches", () => {
    const healthy = auditChurchBrand(church);
    const failing = auditChurchBrand({ ...church, id: "cch_other_02", logoUrl: null });
    const locked = auditChurchBrand({ ...church, id: "cch_lock_03", brandingLocked: 1 });
    const summary = auditSummary([healthy, failing, locked]);
    expect(summary.total).toBe(3);
    expect(summary.passing).toBe(2);
    expect(summary.failing).toBe(1);
    expect(summary.locked).toBe(1);
  });

  it("handles an empty platform without dividing by zero", () => {
    expect(auditSummary([])).toEqual({ total: 0, passing: 0, failing: 0, locked: 0, averageScore: 0 });
  });
});

describe("platform identity", () => {
  it("returns the defaults when the master row is missing", () => {
    expect(toPlatformBranding(null)).toEqual(defaultPlatformBranding);
  });

  it("keeps a stored policy and repairs one it does not recognise", () => {
    const base = {
      platformName: "CCOS",
      tagline: null,
      companyName: null,
      supportEmail: null,
      publicUrl: null,
      logoLightUrl: null,
      logoDarkUrl: null,
      logoIconUrl: null,
      faviconUrl: null,
      ogImageUrl: null,
      watermarkCustomText: null,
      watermarkLinkUrl: null,
      adminDensity: "compact",
    };
    expect(toPlatformBranding({ ...base, watermarkPolicy: "forced_hidden", adminConsoleTheme: "cyber" })).toMatchObject({
      watermarkPolicy: "forced_hidden",
      adminConsoleTheme: "cyber",
      adminDensity: "compact",
    });
    expect(toPlatformBranding({ ...base, watermarkPolicy: "whatever", adminConsoleTheme: "neon" })).toMatchObject({
      watermarkPolicy: "tenant_toggleable",
      adminConsoleTheme: "slate",
    });
  });
});
