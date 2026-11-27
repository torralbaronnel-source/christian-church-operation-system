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

export type ChurchAdminStatus = "invited" | "pending" | "active" | "revoked" | "locked";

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
  /** Contact number, editable from the platform console. */
  phone?: string | undefined;
  /** R2 profile photo URL, mirrored onto the person and member rows. */
  avatarUrl?: string | undefined;
  /**
   * The permanent member number this admin holds on the church roll.
   * Undefined means the admin is not on the roll yet — the console shows that as
   * a missing-member warning, because "no admin without a member" is the rule.
   */
  memberNo?: string | undefined;
};

/** What the console may change about one admin, in one call. */
export type AdminChange = {
  fullName: string;
  email: string;
  phone?: string | null | undefined;
  title: string;
  status: ChurchAdminStatus;
  avatarUrl?: string | null | undefined;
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

/**
 * Addresses a church may never take.
 *
 * Each one is already a real host on the platform — `api.coss.life` answers the
 * API, `files.coss.life` serves stored files, `edge.coss.life` is the custom-domain
 * edge — so a tenant on one of these would shadow live infrastructure.
 */
export const RESERVED_SLUGS: string[] = [
  "api",
  "www",
  "files",
  "edge",
  "app",
  "mail",
  "smtp",
  "imap",
  "pop",
  "dev",
  "staging",
  "admin",
  "console",
  "support",
  "status",
  "docs",
  "portal",
  "cdn",
  "static",
  "assets",
  "auth",
  "login",
  "root",
  "coss",
];

/** The shortest address the platform allows. */
export const SLUG_MIN_LENGTH = 2;

/** The longest address the platform allows — also the cap in normalizeSlug. */
export const SLUG_MAX_LENGTH = 40;

/** What an address needs before it can be provisioned. */
export type SlugVerdict = {
  ok: boolean;
  /** Already a full sentence, safe to print as-is. Empty when ok. */
  message: string;
};

/**
 * One rule for every church address, used by the console form, the server and any
 * future import — so a bad or reserved address can never reach the database and
 * two screens can never disagree about what is allowed.
 */
export function slugVerdict(raw: string, existing: string[] = []): SlugVerdict {
  const slug = normalizeSlug(raw);
  if (!slug) return { ok: false, message: "Enter a church address, like grace." };
  if (raw.trim().length > SLUG_MAX_LENGTH) {
    return {
      ok: false,
      message: `Keep the address to ${SLUG_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (slug.length < SLUG_MIN_LENGTH) {
    return { ok: false, message: `Use at least ${SLUG_MIN_LENGTH} characters.` };
  }
  if (RESERVED_SLUGS.includes(slug)) {
    return { ok: false, message: `"${slug}" belongs to the platform. Pick another address.` };
  }
  if (existing.some((taken) => normalizeSlug(taken) === slug)) {
    return { ok: false, message: "Another church already uses that address." };
  }
  return { ok: true, message: "" };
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

/**
 * What the console collects while provisioning a church, before it is shaped for
 * the API. A form is flat; the API is not — see churchCreatePayload below.
 */
export type NewChurchDraft = {
  name: string;
  slug: string;
  legalName: string;
  country: string;
  adminName: string;
  adminEmail: string;
  adminTitle: string;
  modules: string[];
};

/** The exact body `POST /api/platform/churches/create` accepts. */
export type NewChurchPayload = {
  name: string;
  slug: string;
  legalName?: string;
  country?: string;
  enabledModules: string[];
  admin?: { fullName: string; email: string; title: string };
};

/**
 * Draft → API body, in the one place the difference lives.
 *
 * The API groups the first admin under `admin` with a `fullName`, and calls the
 * module list `enabledModules`. Sending the flat draft instead type-checks fine
 * (extra keys are allowed) but the server silently drops both, which is exactly
 * what used to happen: every provisioned church opened with no modules and no
 * admin. Keeping the mapping here means a screen can never drift again.
 */
export function churchCreatePayload(draft: NewChurchDraft): NewChurchPayload {
  const name = draft.name.trim();
  const payload: NewChurchPayload = {
    name,
    slug: normalizeSlug(draft.slug || name),
    enabledModules: [...draft.modules],
  };

  const legalName = draft.legalName.trim();
  if (legalName) payload.legalName = legalName;

  const country = draft.country.trim();
  if (country) payload.country = country;

  const fullName = draft.adminName.trim();
  const email = draft.adminEmail.trim().toLowerCase();
  if (fullName && email) {
    payload.admin = {
      fullName,
      email,
      title: draft.adminTitle.trim() || "Church Administrator",
    };
  }

  return payload;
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
