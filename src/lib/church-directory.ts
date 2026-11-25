// Platform-level church directory for the `/dev` Developer & Super Admin Portal.
//
// Same pattern as the other *-directory.ts modules: in-memory sample data plus
// pure helpers, so a real select from the `churches` table can replace this later
// without touching the UI. Nothing here talks to the database.

import { edgeTargetDefault, platformDomain } from "./platform-domain";
import { moduleCatalog } from "./roles-directory";

export type ChurchStatus = "active" | "pending" | "suspended" | "archived";
export const churchStatuses: ChurchStatus[] = ["active", "pending", "suspended", "archived"];

/** How each status reads to a person, so no screen has to invent wording. */
export const churchStatusLabels: Record<ChurchStatus, string> = {
  active: "Active",
  pending: "Pending",
  suspended: "Suspended",
  archived: "Archived (read-only)",
};

/**
 * What a church in this status may do.
 *
 * A suspended church is shut: nobody signs in and nothing changes, but every row
 * is kept for a one-click return. An archived church is cold storage: its records
 * may still be read, but no write is allowed until it is reactivated.
 */
export function churchAllowsAction(status: ChurchStatus, action: string): boolean {
  if (status === "active") return true;
  if (status === "archived") return action === "read" || action === "export";
  return false;
}

/** The message a shut church sees at the sign-in screen. */
export function churchClosedMessage(status: ChurchStatus): string | null {
  if (status === "suspended") return "This church organization is suspended. Contact platform support.";
  if (status === "archived") return "This church organization is archived. Contact platform support.";
  return null;
}

export type ChurchAdminStatus = "invited" | "pending" | "active" | "revoked";

/** One admin of a church. Identity lives in WorkOS; this is only the pointer. */
export type ChurchAdminRecord = {
  id: string; // adm_<slug>_<nn>
  churchId: string;
  email: string;
  fullName?: string | undefined;
  title?: string | undefined;
  roleSlug: string;
  status: string; // invited | pending | active | revoked
  workosUserId?: string | undefined;
  workosInvitationId?: string | undefined;
};

/** One public service time, e.g. { label: "Sunday Celebration", time: "10:00 AM" }. */
export type ServiceTime = { label: string; time: string };

/**
 * The part of a church that is public: shown on its own welcome page to anyone
 * who opens the church's address while signed out. Personal, financial and
 * pastoral data never lives here.
 */
export type ChurchPublicProfile = {
  welcomeMessage?: string | undefined;
  serviceTimes?: ServiceTime[] | undefined;
  campusAddress?: string | undefined;
  contactPhone?: string | undefined;
  givingUrl?: string | undefined;
};

export type ChurchRecord = {
  id: string; // cch_<slug>_<nn>
  name: string;
  slug: string; // grace
  legalName?: string | undefined;
  country?: string | undefined; // PH
  customDomain?: string | undefined; // portal.gracechurch.ph
  faviconUrl?: string | undefined;
  logoUrl?: string | undefined;
  primaryColor: string; // #172B4D
  accentColor: string; // #315EAB
  enabledModules: string[]; // ["membership", "finance", ...]
  status: ChurchStatus;
  /** Custom-hostname state, filled by the platform (never typed in by hand). */
  domainProvider?: string | undefined; // cloudflare-saas | manual
  hostnameId?: string | undefined;
  dnsStatus?: string | undefined;
  sslStatus?: string | undefined;
  domainVerifiedAt?: string | undefined;
  members: number;
  admins: number;
  adminName?: string | undefined;
  adminEmail?: string | undefined;
  adminTitle?: string | undefined;
  /** Every admin provisioned for this church through WorkOS. */
  adminInvites?: ChurchAdminRecord[] | undefined;
} & ChurchPublicProfile;

/**
 * Service times arrive as JSON in the database and as parsed values over the
 * wire, so one helper reads both and always returns a clean list: a bad row
 * drops out instead of breaking the welcome page.
 */
export function parseServiceTimes(value: unknown): ServiceTime[] {
  const raw = typeof value === "string" ? safeJson(value) : value;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const item = entry as { label?: unknown; time?: unknown } | null;
      const label = typeof item?.label === "string" ? item.label.trim() : "";
      const time = typeof item?.time === "string" ? item.time.trim() : "";
      return label && time ? { label, time } : null;
    })
    .filter((entry): entry is ServiceTime => entry !== null);
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/**
 * Fields the `/dev` console can patch. Optional text fields also accept `null`,
 * which is how a custom domain, logo or favicon gets cleared.
 */
export type ChurchPatch = Omit<
  Partial<ChurchRecord>,
  "customDomain" | "logoUrl" | "faviconUrl" | "welcomeMessage" | "campusAddress" | "contactPhone" | "givingUrl"
> & {
  customDomain?: string | null;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  // The public welcome page fields clear with null, like the logo and domain.
  welcomeMessage?: string | null;
  campusAddress?: string | null;
  contactPhone?: string | null;
  givingUrl?: string | null;
};

/** Subdomain suffix every church gets for free: <slug>.coss.life */
export const SUBDOMAIN_SUFFIX = platformDomain();

export const DEFAULT_PRIMARY_COLOR = "#172B4D";
export const DEFAULT_ACCENT_COLOR = "#315EAB";

/** Slugs must be lowercase, letters and digits only, single dashes between words. */
export function normalizeSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Permanent church id: cch_grace_01, never reused. */
export function formatChurchId(slug: string, seq: number): string {
  return `cch_${normalizeSlug(slug).replace(/-/g, "_")}_${String(seq).padStart(2, "0")}`;
}

/** Admin id: adm_grace_01, never reused. */
export function formatAdminId(slug: string, seq: number): string {
  return `adm_${normalizeSlug(slug).replace(/-/g, "_")}_${String(seq).padStart(2, "0")}`;
}

export function subdomainFor(church: Pick<ChurchRecord, "slug">): string {
  return `${church.slug}.${SUBDOMAIN_SUFFIX}`;
}

/** Every domain that should resolve to this church, free subdomain first. */
export function domainsFor(church: Pick<ChurchRecord, "slug" | "customDomain">): string[] {
  const own = church.customDomain?.trim();
  return own ? [subdomainFor(church), own] : [subdomainFor(church)];
}

/**
 * Host detection: which church does a visited hostname belong to?
 * `<slug>.<platform domain>` and any custom domain both resolve to their church.
 */
export function churchForHostname(churches: ChurchRecord[], hostname: string): ChurchRecord | null {
  const host = hostname.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!host) return null;
  const custom = churches.find((c) => c.customDomain?.toLowerCase() === host);
  if (custom) return custom;
  const slug = host.endsWith(`.${SUBDOMAIN_SUFFIX}`)
    ? host.slice(0, -(SUBDOMAIN_SUFFIX.length + 1))
    : null;
  return (slug && churches.find((c) => c.slug === slug)) || null;
}

/** White-label identity: the church's own name and colours, never CCOS. */
export function brandingFor(church: ChurchRecord) {
  return {
    portalTitle: church.name,
    logoUrl: church.logoUrl,
    faviconUrl: church.faviconUrl,
    primaryColor: church.primaryColor || DEFAULT_PRIMARY_COLOR,
    accentColor: church.accentColor || DEFAULT_ACCENT_COLOR,
  };
}

/** Default roles created automatically when a church is provisioned. */
export const defaultChurchRoles = ["Senior Pastor", "Church Admin", "Ministry Leader", "Member"];

/** DNS instructions shown to the church. Target is the edge host churches point at. */
export function dnsRecordsFor(
  church: Pick<ChurchRecord, "slug" | "customDomain">,
  target = edgeTargetDefault(),
) {
  const records = [
    { type: "CNAME", host: subdomainFor(church), target, purpose: "Free subdomain" },
  ];
  if (church.customDomain?.trim()) {
    records.push({
      type: "CNAME",
      host: church.customDomain.trim(),
      target,
      purpose: "Custom domain",
    });
  }
  return records;
}

export function statusTotals(churches: ChurchRecord[]) {
  return {
    total: churches.length,
    active: churches.filter((c) => c.status === "active").length,
    members: churches.reduce((sum, c) => sum + c.members, 0),
    admins: churches.reduce((sum, c) => sum + c.admins, 0),
  };
}

export const sampleChurches: ChurchRecord[] = [
  {
    id: formatChurchId("grace", 1),
    name: "Grace Community Church",
    slug: "grace",
    legalName: "Grace Community Church Inc.",
    country: "Philippines",
    customDomain: "portal.gracechurch.ph",
    primaryColor: "#172B4D",
    accentColor: "#315EAB",
    enabledModules: moduleCatalog.map((m) => m.id),
    status: "active",
    members: 1250,
    admins: 3,
    adminName: "Ptr. Juan Dela Cruz",
    adminEmail: "juan@gracechurch.ph",
    adminTitle: "Senior Pastor",
  },
  {
    id: formatChurchId("hope", 2),
    name: "Hope Assembly",
    slug: "hope",
    country: "Philippines",
    primaryColor: "#1F2937",
    accentColor: "#0EA5E9",
    enabledModules: ["dashboard", "membership", "events", "attendance", "ministries"],
    status: "active",
    members: 412,
    admins: 1,
    adminName: "Maria Santos",
    adminEmail: "maria@hopeassembly.ph",
    adminTitle: "Church Administrator",
  },
  {
    id: formatChurchId("light", 3),
    name: "Light of the World Fellowship",
    slug: "light",
    country: "Philippines",
    primaryColor: "#3B1D5E",
    accentColor: "#A855F7",
    enabledModules: ["dashboard", "membership"],
    status: "pending",
    members: 0,
    admins: 0,
  },
];
