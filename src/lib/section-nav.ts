import {
  Baby,
  Clock,
  Droplets,
  Globe,
  GraduationCap,
  HandCoins,
  Heart,
  HeartHandshake,
  Image as ImageIcon,
  Lock,
  MapPin,
  Megaphone,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Type,
  type LucideIcon,
} from "lucide-react";
import { certifiableKinds, milestoneLabels } from "@/features/certificates/certificates-directory";
import { prayerTabs, type PrayerTab } from "@/features/prayer/prayer-directory";

// The pages that are divided into a few sections each.
//
// The sections live in the side bar rather than as a strip inside the page, so
// the reader always knows where they are and the page itself keeps its full
// width for content. One list per page, imported by both the side bar and the
// page, so a section can never exist in one place and not the other.

export type SectionNavItem<Id extends string> = {
  id: Id;
  label: string;
  icon: LucideIcon;
};

/** The address-bar key each page uses for its open section. */
export const sectionSearchKeys = {
  "landing-page": "tab",
  certificates: "kind",
  branding: "tab",
  prayer: "tab",
} as const;

/* -- The church website ---------------------------------------------------- */

export type LandingPageSectionId =
  | "hero"
  | "services"
  | "announcements"
  | "pastor"
  | "giving"
  | "contact";

export const landingPageSections: SectionNavItem<LandingPageSectionId>[] = [
  { id: "hero", label: "Hero & identity", icon: Sparkles },
  { id: "services", label: "Service times", icon: Clock },
  { id: "announcements", label: "Announcements", icon: Megaphone },
  { id: "pastor", label: "Pastoral welcome", icon: HeartHandshake },
  { id: "giving", label: "Online giving", icon: HandCoins },
  { id: "contact", label: "Campus & contact", icon: MapPin },
];

export const landingPageSectionIds = landingPageSections.map((entry) => entry.id) as [
  LandingPageSectionId,
  ...LandingPageSectionId[],
];

/* -- The certificate register --------------------------------------------- */

export type CertificateSectionId = (typeof certifiableKinds)[number];

const certificateIcons: Record<string, LucideIcon> = {
  baptism: Droplets,
  dedication: Baby,
  wedding: Heart,
  "membership-class": GraduationCap,
};

export const certificateSections: SectionNavItem<CertificateSectionId>[] = certifiableKinds.map(
  (kind) => ({
    id: kind as CertificateSectionId,
    label: milestoneLabels[kind],
    icon: certificateIcons[kind] ?? Droplets,
  }),
);

export const certificateSectionIds = certifiableKinds as [CertificateSectionId, ...CertificateSectionId[]];

/* -- Church branding ------------------------------------------------------- */

export type BrandingSectionId = "assets" | "colors" | "styles" | "terms";

export const brandingSections: SectionNavItem<BrandingSectionId>[] = [
  { id: "assets", label: "Assets", icon: ImageIcon },
  { id: "colors", label: "Colours", icon: Palette },
  { id: "styles", label: "Styles", icon: SlidersHorizontal },
  { id: "terms", label: "Terms", icon: Type },
];

export const brandingSectionIds = brandingSections.map((entry) => entry.id) as [
  BrandingSectionId,
  ...BrandingSectionId[],
];

/* -- Prayer requests ------------------------------------------------------- */

export type PrayerSectionId = PrayerTab;

export const prayerSections: SectionNavItem<PrayerSectionId>[] = [
  { id: "public", label: "Public wall", icon: Globe },
  { id: "intercessory", label: "Prayer warriors", icon: Lock },
  { id: "pastors", label: "Pastors only", icon: ShieldCheck },
];

export const prayerSectionIds = prayerTabs;

/**
 * The section a page shows when the address says nothing.
 *
 * Typing `/prayer` is the same as `/prayer?tab=public`, so a shared link that
 * drops the parameter still opens a real section instead of a blank page.
 */
export const sectionDefaults = {
  "landing-page": "hero",
  certificates: "baptism",
  branding: "assets",
  prayer: "public",
} as const;
