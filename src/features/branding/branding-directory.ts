// Church brand & identity: the presets, the shape saved to Turso, and the
// rules that keep a saved brand readable. Frontend-safe — no database imports.
import { z } from "zod";
import { isHexColor } from "@/lib/color-contrast";
import { defaultTerminology, parseTerminology, terminologyFields, type Terminology } from "@/lib/terminology";

export type BrandingSidebarStyle = "light" | "brand" | "dark";
export type BrandingRadius = "compact" | "standard" | "rounded" | "smooth";

export const sidebarStyleOptions: { value: BrandingSidebarStyle; label: string; text: string }[] = [
  { value: "light", label: "Clean Light", text: "White sidebar with a hairline border. Easiest to read." },
  { value: "brand", label: "Brand Flood", text: "Sidebar filled with your primary colour." },
  { value: "dark", label: "Midnight Charcoal", text: "Charcoal slate sidebar for dark rooms and AV booths." },
];

export const radiusOptions: { value: BrandingRadius; label: string; text: string }[] = [
  { value: "compact", label: "Compact", text: "4px corners" },
  { value: "standard", label: "Standard", text: "6px corners" },
  { value: "rounded", label: "Rounded", text: "8px corners" },
  { value: "smooth", label: "Smooth", text: "12px corners" },
];

/** One-click palettes. Each is a church style, not a random colour pair. */
export const brandPresets: { name: string; text: string; primary: string; accent: string }[] = [
  { name: "Cathedral Classic", text: "Traditional, multi-service city church", primary: "#172B4D", accent: "#315EAB" },
  { name: "Harvest Gold", text: "Contemporary fellowship and community work", primary: "#1F2937", accent: "#D97706" },
  { name: "Living Vine", text: "Family, growth and discipleship", primary: "#064E3B", accent: "#10B981" },
  { name: "Covenant Royalty", text: "Liturgical, Pentecostal and Apostolic", primary: "#3B1D5E", accent: "#A855F7" },
  { name: "Grace Heritage", text: "Reformed, Presbyterian and heritage churches", primary: "#4A1D24", accent: "#E11D48" },
  { name: "Modern Minimal", text: "Tech-forward, Gen-Z and urban church plants", primary: "#0F172A", accent: "#0284C7" },
];

/** The logo slots, in the order the Assets tab lists them. */
export const logoSlotFields = [
  { key: "logoUrl", label: "Horizontal logo", text: "Shown in the top bar and the public welcome page. SVG or PNG, about 4:1." },
  { key: "logoDarkUrl", label: "Horizontal logo for dark backgrounds", text: "Used where the background is dark. Optional." },
  { key: "logoIconUrl", label: "Square mark / monogram", text: "Shown in the collapsed sidebar and as the avatar fallback. 1:1." },
  { key: "faviconUrl", label: "Browser tab icon", text: "32px to 64px. PNG, SVG or ICO." },
  { key: "appleTouchIconUrl", label: "Home-screen icon", text: "180px PNG for Add to Home Screen on phones." },
] as const;

export type LogoSlotKey = (typeof logoSlotFields)[number]["key"];

/** Everything the branding tab reads and writes. */
export type ChurchBranding = {
  churchId: string;
  name: string;
  slug: string;
  tagline: string | null;
  logoUrl: string | null;
  logoDarkUrl: string | null;
  logoIconUrl: string | null;
  faviconUrl: string | null;
  appleTouchIconUrl: string | null;
  primaryColor: string;
  accentColor: string;
  sidebarStyle: BrandingSidebarStyle;
  borderRadius: BrandingRadius;
  terminology: Terminology;
};

/** What a church gets before it changes anything: its own name and neutral colours. */
export function starterBranding(church: { id: string; name: string; slug: string }): ChurchBranding {
  return {
    churchId: church.id,
    name: church.name,
    slug: church.slug,
    tagline: null,
    logoUrl: null,
    logoDarkUrl: null,
    logoIconUrl: null,
    faviconUrl: null,
    appleTouchIconUrl: null,
    primaryColor: "#172B4D",
    accentColor: "#315EAB",
    sidebarStyle: "light",
    borderRadius: "standard",
    terminology: defaultTerminology,
  };
}

const urlOrNull = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .transform((value) => (value ? value : null))
  .refine((value) => value === null || /^https?:\/\//i.test(value), "A logo address must start with http:// or https://.");

const colour = z
  .string()
  .trim()
  .transform((value) => value.replace(/^#/, "").toUpperCase())
  .transform((value) => `#${value}`)
  .refine((value) => isHexColor(value), "Pick a colour as #RRGGBB, for example #172B4D.");

/** The exact shape a save may carry. Anything else is refused. */
export const brandingDraftSchema = z.object({
  // The church's own display name is part of its brand. The slug is deliberately
  // absent: it is the permanent identifier behind the church's address, its QR
  // passes and its tenant isolation, so no branding save may change it.
  name: z
    .string()
    .trim()
    .min(2, "Church name must be at least 2 characters.")
    .max(100, "Keep the church name under 100 characters."),
  tagline: z.string().trim().max(120).nullable().transform((value) => (value && value.length ? value : null)),
  logoUrl: urlOrNull,
  logoDarkUrl: urlOrNull,
  logoIconUrl: urlOrNull,
  faviconUrl: urlOrNull,
  appleTouchIconUrl: urlOrNull,
  primaryColor: colour,
  accentColor: colour,
  sidebarStyle: z.enum(["light", "brand", "dark"]),
  borderRadius: z.enum(["compact", "standard", "rounded", "smooth"]),
  terminology: z
    .object({ communityTerm: z.string().max(60), leaderTerm: z.string().max(60), financeTerm: z.string().max(60), ministryTerm: z.string().max(60), memberTerm: z.string().max(60), attendanceTerm: z.string().max(60) })
    .optional(),
});

export type BrandingDraft = z.infer<typeof brandingDraftSchema>;

/** Read the church's stored branding, filling every blank with the starter value. */
export function toBranding(row: {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  logoUrl: string | null;
  logoDarkUrl: string | null;
  logoIconUrl: string | null;
  faviconUrl: string | null;
  appleTouchIconUrl: string | null;
  primaryColor: string;
  accentColor: string;
  sidebarStyle: string;
  borderRadius: string;
  terminologyConfig: string | null;
}): ChurchBranding {
  return {
    churchId: row.id,
    name: row.name,
    slug: row.slug,
    tagline: row.tagline,
    logoUrl: row.logoUrl,
    logoDarkUrl: row.logoDarkUrl,
    logoIconUrl: row.logoIconUrl,
    faviconUrl: row.faviconUrl,
    appleTouchIconUrl: row.appleTouchIconUrl,
    primaryColor: isHexColor(row.primaryColor) ? row.primaryColor : "#172B4D",
    accentColor: isHexColor(row.accentColor) ? row.accentColor : "#315EAB",
    sidebarStyle: row.sidebarStyle === "brand" || row.sidebarStyle === "dark" ? row.sidebarStyle : "light",
    borderRadius:
      row.borderRadius === "compact" || row.borderRadius === "rounded" || row.borderRadius === "smooth" ? row.borderRadius : "standard",
    terminology: parseTerminology(row.terminologyConfig),
  };
}

/** Keep only the six known wording keys, so nothing else lands in the column. */
export function normalizeTerminology(raw: Record<string, string> | undefined): Terminology {
  const out = { ...defaultTerminology };
  if (!raw) return out;
  for (const field of terminologyFields) {
    const value = raw[field.key];
    if (typeof value === "string" && value.trim()) out[field.key] = value.trim().slice(0, 60);
  }
  return out;
}
