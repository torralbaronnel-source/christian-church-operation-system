import { RESERVED_SLUGS, normalizeSlug, subdomainFor, SLUG_MAX_LENGTH, SLUG_MIN_LENGTH } from "./church-directory";

// The church portal application, as both the public form and the console read it.
//
// Pure module: no database, no request — safe to import from a route, a console
// component and the API at the same time. The words a reviewer sees ("Waiting
// for review", "Provisioned") are decided here once, so the badge in the table
// and the badge in the drawer can never disagree.

export const portalRequestStatuses = [
  "pending",
  "under_review",
  "approved",
  "provisioned",
  "rejected",
] as const;
export type PortalRequestStatus = (typeof portalRequestStatuses)[number];

export const portalRequestStatusLabels: Record<PortalRequestStatus, string> = {
  pending: "Waiting for review",
  under_review: "Under review",
  approved: "Approved",
  provisioned: "Provisioned",
  rejected: "Declined",
};

/** Badge colours, matching the status pills the rest of the console uses. */
export const portalRequestStatusTones: Record<PortalRequestStatus, string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  under_review: "bg-sky-50 text-sky-700 border-sky-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  provisioned: "bg-emerald-600 text-white border-emerald-600",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
};

/**
 * The modules an applicant can ask for.
 *
 * Ids, not labels: these are the same ids a tenant's `enabledModules` holds, so
 * approving a request enables exactly what the church picked instead of a
 * translation of it.
 */
export const portalRequestModuleChoices: { id: string; name: string }[] = [
  { id: "membership", name: "Church Membership" },
  { id: "attendance", name: "Attendance & Check-in" },
  { id: "finance", name: "Finance" },
  { id: "ministries", name: "Ministries & Teams" },
  { id: "events", name: "Events" },
  { id: "certificates", name: "Certificates" },
  { id: "pastoral-care", name: "Pastoral Care" },
  { id: "landing-page", name: "Church Website" },
  { id: "support", name: "Support Tickets" },
];

/**
 * Modules every new tenant gets whatever was asked for.
 *
 * A church with no dashboard, no user list and no settings has no way to invite
 * its own staff or change its own name, so these three are never left out.
 */
export const baselinePortalModules = ["dashboard", "users-roles", "settings"];

export const congregationSizes = [
  "Under 100",
  "100–300",
  "300–700",
  "700–1,500",
  "1,500 and above",
] as const;

export const requesterRoles = [
  "Senior Pastor",
  "Executive Pastor",
  "Church Administrator",
  "Ministry Leader",
  "IT / Media Volunteer",
] as const;

/** One application, as the console renders it. */
export type PortalRequestRecord = {
  id: string;
  churchName: string;
  desiredSlug: string;
  portalUrl: string;
  denominationOrNetwork?: string | undefined;
  city: string;
  province: string;
  country: string;
  requesterFullName: string;
  requesterRole: string;
  requesterEmail: string;
  requesterPhone: string;
  approxCongregationSize: string;
  currentSystemUsed?: string | undefined;
  requestReason: string;
  targetLaunchDate?: string | undefined;
  priorityModules: string[];
  status: PortalRequestStatus;
  reviewedBy?: string | undefined;
  reviewedAt?: string | undefined;
  reviewerNotes?: string | undefined;
  rejectionReason?: string | undefined;
  provisionedChurchId?: string | undefined;
  provisionedAt?: string | undefined;
  createdAt: string;
  updatedAt: string;
};

/** A request that is still waiting for a human, in either waiting state. */
export function isOpenRequest(status: PortalRequestStatus): boolean {
  return status === "pending" || status === "under_review";
}

/** Modules to enable when this request is approved: what they asked for, plus the basics. */
export function modulesForApproval(priorityModules: string[]): string[] {
  const known = portalRequestModuleChoices.map((choice) => choice.id);
  const chosen = priorityModules.filter((id) => known.includes(id));
  return [...new Set([...baselinePortalModules, ...chosen])];
}

/** The list stored as JSON, read back without ever throwing on a bad value. */
export function parsePriorityModules(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** Human names for the modules a church picked, for the review drawer. */
export function moduleNames(ids: string[]): string[] {
  return ids.map((id) => portalRequestModuleChoices.find((choice) => choice.id === id)?.name ?? id);
}

/** The address the church will live at, built the same way a tenant's is. */
export function portalUrlForSlug(slug: string): string {
  return subdomainFor({ slug: normalizeSlug(slug) });
}

/**
 * Whether a wanted address can become a tenant.
 *
 * Same rule the console and the provisioning engine use, plus the addresses that
 * already belong to a church: an application for `gnccc` while `gnccc` exists is
 * a duplicate, not a request. `takenSlugs` comes from the `churches` table.
 */
export function slugApplicationVerdict(
  raw: string,
  takenSlugs: string[],
): { ok: true; slug: string } | { ok: false; message: string } {
  const slug = normalizeSlug(raw);
  if (!slug) return { ok: false, message: "Enter the address you would like for your church." };
  if (slug.length < SLUG_MIN_LENGTH) {
    return { ok: false, message: `Use at least ${SLUG_MIN_LENGTH} letters for the address.` };
  }
  if (slug.length > SLUG_MAX_LENGTH) {
    return { ok: false, message: `Keep the address under ${SLUG_MAX_LENGTH} letters.` };
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return { ok: false, message: "Use lowercase letters, numbers and hyphens only." };
  }
  if (RESERVED_SLUGS.includes(slug)) {
    return { ok: false, message: `"${slug}" is kept for the platform. Choose another address.` };
  }
  if (takenSlugs.includes(slug)) {
    return { ok: false, message: `"${slug}" is already a church on CCOS.` };
  }
  return { ok: true, slug };
}

/** Search box and status chip in one place, so the table and its counts agree. */
export function filterPortalRequests(
  rows: PortalRequestRecord[],
  query: string,
  status: PortalRequestStatus | "all",
): PortalRequestRecord[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (status !== "all" && row.status !== status) return false;
    if (!needle) return true;
    return [
      row.churchName,
      row.desiredSlug,
      row.requesterFullName,
      row.requesterEmail,
      row.city,
      row.province,
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

/** One number per status, for the KPI cards and the filter chips. */
export function portalRequestCounts(rows: PortalRequestRecord[]): Record<PortalRequestStatus | "all", number> {
  const counts = { all: rows.length, pending: 0, under_review: 0, approved: 0, provisioned: 0, rejected: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/** A phone number typed any of the local ways, shown one way. */
export function formatPhilippinePhone(value: string): string {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+63") && digits.length === 13) {
    return `+63 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  if (digits.startsWith("09") && digits.length === 11) {
    return `+63 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return value.trim();
}
