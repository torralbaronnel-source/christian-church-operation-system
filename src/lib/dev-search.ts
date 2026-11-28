// URL state for the platform `/dev` console.
//
// Same rule as the rest of the app: list state (section, search, status filter)
// lives in URL search params so a view is shareable and the cache keys stay
// deterministic. Pure module — safe to import from routes and components.
import { z } from "zod";
import type { ChurchStatus } from "./church-directory";
import { portalRequestStatuses, type PortalRequestStatus } from "./portal-requests-directory";

export const devSections = [
  "overview",
  "requests",
  "churches",
  "organization",
  "registry",
  "logins",
  "admins",
  "people",
  "tickets",
  "domains",
  "themes",
  "audit",
  "privacy",
  "records",
  "health",
] as const;
export type DevSection = (typeof devSections)[number];

export const devStatusFilters = ["all", "active", "pending", "suspended"] as const;
export type DevStatusFilter = (typeof devStatusFilters)[number];

/** `.catch()` keeps a hand-typed URL working instead of throwing a 500. */
export const devSearchSchema = z.object({
  section: z.enum(devSections).catch("overview"),
  q: z.string().catch(""),
  status: z.enum(devStatusFilters).catch("all"),
  church: z.string().catch(""),
  // People Desk state
  pplStatus: z.enum(["all", "active", "invited", "suspended"]).catch("all"),
  pplRole: z.string().catch("all"),
  pplChurch: z.string().catch(""),
  person: z.string().catch(""),
  // Audit log state
  auditAction: z.enum(["all", "create", "update", "delete"]).catch("all"),
  // Portal requests: the status chip and the open review drawer.
  reqStatus: z.enum(["all", ...portalRequestStatuses]).catch("all"),
  request: z.string().catch(""),
});

/** The status chips on the Portal Requests table, "all" first. */
export const requestStatusFilters: (PortalRequestStatus | "all")[] = ["all", ...portalRequestStatuses];

export type DevSearch = z.infer<typeof devSearchSchema>;

export const sectionTitles: Record<DevSection, string> = {
  overview: "Overview",
  requests: "Portal Requests",
  churches: "Churches",
  organization: "Organization",
  registry: "Global Registry",
  logins: "Logins",
  admins: "Admins",
  people: "People Desk",
  tickets: "Support tickets",
  domains: "Domains & DNS",
  themes: "Branding",
  audit: "Audit log",
  privacy: "Privacy desk",
  records: "Record eraser",
  health: "System health",
};

export const sectionBlurbs: Record<DevSection, string> = {
  requests:
    "Church applications from the website — review the leader, then provision the tenant in one click.",
  overview: "The whole platform at a glance — tenants, admins and billing-ready modules.",
  churches: "Every church running on CCOS. Open one to edit its domain, branding and modules.",
  organization:
    "Group churches into districts and regions, record mother and daughter churches, and narrow a staff member's reach to one place — grouping only, never a church's records.",
  registry:
    "One person, one row — every church that holds them, whether the card in their hand still works, and the numbers two churches happen to share. Cards are created and voided here, so the office never hunts through a member record.",
  logins:
    "One email address is one login. Every address a church has given access to is listed here, and an address that somehow points at two accounts is repaired in one press — no church loses the access it granted.",
  admins: "Who was provisioned for each church. Credentials live in WorkOS, never in Turso.",
  people: "Admins, pastors, staff and volunteers across every church — roles and status only.",
  tickets: "Every ticket raised by a church, with public replies and internal staff notes.",
  domains: "Free subdomains, custom domains and the DNS records each church must publish.",
  themes: "White-label each church, audit every brand, and manage the platform's own identity.",
  audit: "Every change made in this console, with before and after snapshots.",
  privacy:
    "One church's data protection officer, consent choices, erasure requests and the incident button — kept out of personal settings.",
  records:
    "Delete one person's own records — attendance, milestones, prayer needs — from a church that cannot or will not. Owner only, always with a reason, always with an audit line.",
  health:
    "Whether the database, files, mail, queue and schedule answer — one line each, so a single outage cannot hide the rest.",
};

/** Filter the tenant list by the search box and the status chip row. */
export function filterChurches<T extends { name: string; slug: string; id: string; status: ChurchStatus; customDomain?: string | undefined }>(
  churches: T[],
  query: string,
  status: DevStatusFilter,
): T[] {
  const needle = query.trim().toLowerCase();
  return churches.filter((church) => {
    if (status !== "all" && church.status !== status) return false;
    if (!needle) return true;
    return `${church.name} ${church.slug} ${church.id} ${church.customDomain ?? ""}`
      .toLowerCase()
      .includes(needle);
  });
}

/** Counts per status, for the filter chips. */
export function statusCounts(churches: { status: ChurchStatus }[]) {
  return {
    all: churches.length,
    active: churches.filter((c) => c.status === "active").length,
    pending: churches.filter((c) => c.status === "pending").length,
    suspended: churches.filter((c) => c.status === "suspended").length,
  };
}
