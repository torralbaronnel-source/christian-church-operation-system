// Platform branding: the master identity, the ecclesiastical presets, and the
// audit rules that score every church's brand.
//
// Frontend-safe — no database imports. The rules live here so the console screen
// and the worker endpoints score a church the same way; a screen that says
// "passes AA" and an endpoint that says "low contrast" would be worse than no
// score at all.
import { contrastRatio, isHexColor } from "@/lib/color-contrast";

export type WatermarkPolicy = "forced_visible" | "tenant_toggleable" | "forced_hidden";
export type AdminConsoleTheme = "slate" | "cyber" | "nord" | "high_contrast";
export type AdminDensity = "compact" | "standard";

export const watermarkPolicyOptions: {
  value: WatermarkPolicy;
  label: string;
  text: string;
}[] = [
  {
    value: "forced_visible",
    label: "Always visible",
    text: "Every church portal shows the platform watermark.",
  },
  {
    value: "tenant_toggleable",
    label: "Church decides",
    text: "A church admin may hide it from their own settings. Default.",
  },
  {
    value: "forced_hidden",
    label: "Never visible",
    text: "Fully white-labelled: no platform footprint on any tenant.",
  },
];

export const consoleThemeOptions: { value: AdminConsoleTheme; label: string; text: string }[] = [
  { value: "slate", label: "Midnight Slate", text: "Deep neutral slate. The default." },
  { value: "cyber", label: "Cyber Onyx", text: "Near-black with an amber highlight." },
  { value: "nord", label: "Nord Navy", text: "Arctic navy, low eye strain at night." },
  {
    value: "high_contrast",
    label: "High Contrast Ops",
    text: "Maximum legibility for a busy ops desk.",
  },
];

export const densityOptions: { value: AdminDensity; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "standard", label: "Standard" },
];

/**
 * Seven master presets. Each is a whole church identity — colour pair, sidebar
 * surface and corner radius — not just a colour pair, so a church gets a
 * coherent look in one click.
 */
export type MasterPreset = {
  id: string;
  name: string;
  text: string;
  primary: string;
  accent: string;
  sidebarStyle: "light" | "brand" | "dark";
  borderRadius: "compact" | "standard" | "rounded" | "smooth";
};

export const masterPresets: MasterPreset[] = [
  {
    id: "deep-navy",
    name: "Executive Grace",
    text: "Multi-site modern evangelical",
    primary: "#172B4D",
    accent: "#315EAB",
    sidebarStyle: "light",
    borderRadius: "standard",
  },
  {
    id: "cathedral-gold",
    name: "Anglican Sovereign",
    text: "Traditional, Anglican, liturgical",
    primary: "#1B2430",
    accent: "#D4AF37",
    sidebarStyle: "brand",
    borderRadius: "compact",
  },
  {
    id: "flame-crimson",
    name: "Pentecostal Fire",
    text: "Charismatic and youth movements",
    primary: "#1E1014",
    accent: "#DC2626",
    sidebarStyle: "dark",
    borderRadius: "smooth",
  },
  {
    id: "forest-grace",
    name: "Living Waters",
    text: "Community, Baptist, family focus",
    primary: "#0F291E",
    accent: "#10B981",
    sidebarStyle: "light",
    borderRadius: "rounded",
  },
  {
    id: "royal-purple",
    name: "Kingdom Majesty",
    text: "Contemporary and creative arts",
    primary: "#241434",
    accent: "#8B5CF6",
    sidebarStyle: "dark",
    borderRadius: "smooth",
  },
  {
    id: "slate-minimal",
    name: "Nordic Clarity",
    text: "Modern tech-forward churches",
    primary: "#0F172A",
    accent: "#0284C7",
    sidebarStyle: "light",
    borderRadius: "compact",
  },
  {
    id: "cyber-matrix",
    name: "Midnight Obsidian",
    text: "Contemporary metro campuses",
    primary: "#09090B",
    accent: "#F59E0B",
    sidebarStyle: "dark",
    borderRadius: "standard",
  },
];

export function presetById(id: string): MasterPreset | undefined {
  return masterPresets.find((preset) => preset.id === id);
}

/** The platform's own identity, as the console reads and writes it. */
export type PlatformBranding = {
  platformName: string;
  tagline: string | null;
  companyName: string | null;
  supportEmail: string | null;
  publicUrl: string | null;
  logoLightUrl: string | null;
  logoDarkUrl: string | null;
  logoIconUrl: string | null;
  faviconUrl: string | null;
  ogImageUrl: string | null;
  watermarkPolicy: WatermarkPolicy;
  watermarkCustomText: string | null;
  watermarkLinkUrl: string | null;
  adminConsoleTheme: AdminConsoleTheme;
  adminDensity: AdminDensity;
};

/** What a fresh install shows before the owner changes anything. */
export const defaultPlatformBranding: PlatformBranding = {
  platformName: "CCOS",
  tagline: "Next-Generation Church Management & Operations Platform",
  companyName: "NextLevelPanel Technologies",
  supportEmail: "support@nextlevelpanel.site",
  publicUrl: "https://nextlevelpanel.site",
  logoLightUrl: null,
  logoDarkUrl: null,
  logoIconUrl: null,
  faviconUrl: null,
  ogImageUrl: null,
  watermarkPolicy: "tenant_toggleable",
  watermarkCustomText: "Powered by CCOS",
  watermarkLinkUrl: "https://nextlevelpanel.site",
  adminConsoleTheme: "slate",
  adminDensity: "standard",
};

/** Read a stored row, filling every blank with the platform default. */
export function toPlatformBranding(
  row: {
    platformName: string;
    tagline: string | null;
    companyName: string | null;
    supportEmail: string | null;
    publicUrl: string | null;
    logoLightUrl: string | null;
    logoDarkUrl: string | null;
    logoIconUrl: string | null;
    faviconUrl: string | null;
    ogImageUrl: string | null;
    watermarkPolicy: string;
    watermarkCustomText: string | null;
    watermarkLinkUrl: string | null;
    adminConsoleTheme: string;
    adminDensity: string;
  } | null,
): PlatformBranding {
  if (!row) return defaultPlatformBranding;
  return {
    platformName: row.platformName || defaultPlatformBranding.platformName,
    tagline: row.tagline,
    companyName: row.companyName,
    supportEmail: row.supportEmail,
    publicUrl: row.publicUrl,
    logoLightUrl: row.logoLightUrl,
    logoDarkUrl: row.logoDarkUrl,
    logoIconUrl: row.logoIconUrl,
    faviconUrl: row.faviconUrl,
    ogImageUrl: row.ogImageUrl,
    watermarkPolicy:
      row.watermarkPolicy === "forced_visible" || row.watermarkPolicy === "forced_hidden"
        ? row.watermarkPolicy
        : "tenant_toggleable",
    watermarkCustomText: row.watermarkCustomText,
    watermarkLinkUrl: row.watermarkLinkUrl,
    adminConsoleTheme:
      row.adminConsoleTheme === "cyber" ||
      row.adminConsoleTheme === "nord" ||
      row.adminConsoleTheme === "high_contrast"
        ? row.adminConsoleTheme
        : "slate",
    adminDensity: row.adminDensity === "compact" ? "compact" : "standard",
  };
}

/** One church's brand-audit verdict. */
export type BrandAudit = {
  churchId: string;
  churchName: string;
  slug: string;
  score: number;
  isWcagPass: boolean;
  primaryContrast: number;
  accentContrast: number;
  issues: string[];
  primaryColor: string;
  accentColor: string;
  sidebarStyle: string;
  isLocked: boolean;
  appliedPresetId: string;
};

/**
 * Score a church's brand out of 100.
 *
 * The weights say what actually breaks in a church portal: an unreadable
 * primary colour ruins every button (30), a missing logo makes the shell look
 * unfinished (25), a missing favicon shows the platform's mark in the tab (15),
 * and a dark sidebar with no dark logo leaves an invisible mark (10).
 * Colours that are not hex at all are reported as broken rather than scored.
 */
export function auditChurchBrand(church: {
  id: string;
  name: string;
  slug: string;
  primaryColor: string;
  accentColor: string;
  sidebarStyle: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  logoDarkUrl: string | null;
  brandingLocked: number | null;
  appliedPresetId: string | null;
}): BrandAudit {
  const issues: string[] = [];
  let score = 100;

  const primaryOk = isHexColor(church.primaryColor);
  const accentOk = isHexColor(church.accentColor);
  const primaryContrast = primaryOk ? contrastRatio(church.primaryColor, "#FFFFFF") : 1;
  const accentContrast = accentOk ? contrastRatio(church.accentColor, "#FFFFFF") : 1;
  // 4.5:1 is the WCAG AA floor for body text, so a button label on the primary
  // colour must clear it. Large text may go to 3:1, which is reported separately.
  const isWcagPass = primaryOk && primaryContrast >= 4.5;

  if (!primaryOk) {
    score -= 30;
    issues.push(`Primary colour is not a #RRGGBB value (${church.primaryColor})`);
  } else if (primaryContrast < 4.5) {
    score -= 30;
    issues.push(`Low primary contrast (${primaryContrast.toFixed(2)}:1, needs 4.5:1)`);
  }

  if (!accentOk) {
    score -= 10;
    issues.push(`Accent colour is not a #RRGGBB value (${church.accentColor})`);
  } else if (accentContrast < 3) {
    score -= 10;
    issues.push(`Accent is hard to see on white (${accentContrast.toFixed(2)}:1, needs 3:1)`);
  }

  if (!church.logoUrl) {
    score -= 25;
    issues.push("Missing horizontal logo");
  }
  if (!church.faviconUrl) {
    score -= 15;
    issues.push("Missing custom favicon");
  }
  if (!church.logoDarkUrl && church.sidebarStyle === "dark") {
    score -= 10;
    issues.push("Dark sidebar selected without a dark-mode logo");
  }

  return {
    churchId: church.id,
    churchName: church.name,
    slug: church.slug,
    score: Math.max(0, score),
    isWcagPass,
    primaryContrast,
    accentContrast,
    issues,
    primaryColor: church.primaryColor,
    accentColor: church.accentColor,
    sidebarStyle: church.sidebarStyle,
    isLocked: (church.brandingLocked ?? 0) === 1,
    appliedPresetId: church.appliedPresetId ?? "custom",
  };
}

/** The console's headline numbers: how many churches are healthy. */
export function auditSummary(results: BrandAudit[]) {
  return {
    total: results.length,
    passing: results.filter((result) => result.score >= 80 && result.isWcagPass).length,
    failing: results.filter((result) => result.score < 80 || !result.isWcagPass).length,
    locked: results.filter((result) => result.isLocked).length,
    averageScore: results.length
      ? Math.round(results.reduce((sum, result) => sum + result.score, 0) / results.length)
      : 0,
  };
}
