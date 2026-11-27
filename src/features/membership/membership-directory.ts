// Pure types and helpers for the Church Membership module.
//
// Same rule as the other *-directory.ts modules: no database, no React — only
// types, constants and small pure functions. That keeps the rules that matter
// testable on their own:
//   1. the permanent member number is never reused;
//   2. a member with no ministry stays blank (`—`), never "Unassigned";
//   3. only the roles in the RBAC matrix may read pastoral notes, edit records
//      or archive a member.
import { sampleRoles, type PermissionLevel } from "@/lib/roles-directory";

/* ── Statuses ────────────────────────────────────────────────────────────── */

export const memberStatuses = [
  "active",
  "new_convert",
  "visitor",
  "inactive",
  "under_care",
] as const;
export type MemberStatus = (typeof memberStatuses)[number];

/**
 * A roll row a permanent pass may still open.
 *
 * Every status on the roll is somebody a church would happily count on a
 * Sunday - a visitor and a new convert most of all, since that is exactly who
 * turns up. Two are not: `inactive` is a person who has left, and `archived` is
 * a row kept as a tombstone (or folded into the mother church's roll). Counting
 * either one present would inflate a service with people who were not there.
 *
 * A whitelist, not a list of two exclusions: a status added later has to be
 * considered on purpose instead of quietly letting strangers through a door.
 */
const attendableStatuses = new Set<string>(["active", "new_convert", "visitor", "under_care"]);

export function memberCanAttend(status: string): boolean {
  return attendableStatuses.has(status);
}

export const memberStatusLabels: Record<MemberStatus, string> = {
  active: "Active",
  new_convert: "New Convert",
  visitor: "Visitor",
  inactive: "Inactive",
  under_care: "Under Care",
};

export const memberStatusTones: Record<MemberStatus, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  new_convert: "bg-accent text-primary border-border",
  visitor: "bg-amber-50 text-amber-700 border-amber-200",
  inactive: "bg-muted text-muted-foreground border-border",
  under_care: "bg-sky-50 text-sky-700 border-sky-200",
};

export const familyRoles = ["Head", "Spouse", "Child", "Dependent"] as const;
export type FamilyRole = (typeof familyRoles)[number];

export const civilStatuses = ["Single", "Married", "Widowed", "Separated"] as const;

/* ── Records ─────────────────────────────────────────────────────────────── */

/** A member as the portal sees them. Dates are YYYY-MM-DD text. */
export type MemberRecord = {
  id: string; // mem_<slug>_<nn>
  churchId: string;
  permanentMemberNo: string; // CCOS-2026-00001
  title?: string | undefined;
  firstName: string;
  lastName: string;
  email?: string | undefined;
  phone?: string | undefined;
  socialMedia?: string | undefined;

  homeAddress?: string | undefined;
  birthday?: string | undefined;
  civilStatus?: string | undefined;
  emergencyContact?: string | undefined;
  emergencyPhone?: string | undefined;

  householdName?: string | undefined;
  familyRole?: string | undefined;
  familyNotes?: string | undefined;

  status: MemberStatus;
  firstVisitDate?: string | undefined;
  salvationDate?: string | undefined;
  waterBaptismDate?: string | undefined;
  membershipClassDate?: string | undefined;

  /** NULL when the member serves in no ministry — rendered as a blank dash. */
  ministry: string | null;

  /**
   * How often this person has been marked present on their own roll, and when
   * they last were. Filled only by the check-in desk's lookup, so the usher can
   * see whether someone is a regular or a first-timer without opening anything
   * else. Undefined everywhere else — a directory row does not pay for it.
   */
  attendanceCount?: number | undefined;
  lastPresentAt?: string | undefined;
  servingTitle?: string | undefined;

  pastoralNotes?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
};

/** What the form submits: everything except the permanent number. */
export type MemberDraft = Omit<MemberRecord, "id" | "permanentMemberNo" | "churchId" | "createdAt" | "updatedAt">;

export type MemberInput = MemberDraft & {
  churchId?: string | null | undefined;
  /** Which role is acting, so the server can enforce the RBAC matrix. */
  actorRole: string;
};

export type MemberChange = Partial<MemberDraft>;

export const emptyMemberDraft: MemberDraft = {
  firstName: "",
  lastName: "",
  status: "active",
  ministry: null,
};

/* ── Identity helpers ────────────────────────────────────────────────────── */

/**
 * A permanent member number. Never recomputed for an existing member and never
 * handed to anyone else, which is why the sequence only ever grows.
 */
export function formatPermanentMemberNo(seq: number, year = 2026): string {
  return `CCOS-${year}-${String(seq).padStart(5, "0")}`;
}

export function formatMemberId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 26);
  return `mem_${clean}_${String(seq).padStart(3, "0")}`;
}

export function nextSequenceFrom(memberNos: string[]): number {
  let highest = 0;
  for (const value of memberNos) {
    const match = value.match(/CCOS-\d{4}-(\d+)/);
    if (match?.[1]) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

/**
 * The QR payload for a member's pass.
 *
 * Carries the permanent number the old way, and is kept only for the demo roll
 * and for a church that has not issued a permanent pass yet. A pass printed by
 * a real church carries an opaque token instead (`https://coss.life/q/<token>`),
 * because three churches may each hand this same number to a different person.
 */
export function memberPassPayload(memberNo: string): string {
  return `ccos://member/${memberNo.toUpperCase()}`;
}

/** Accept the member number from a pass or a hand-typed entry. */
export function normalizeMemberNo(value: string): string | undefined {
  const match = value.match(/CCOS-\d{4}-\d{4,5}/i);
  return match ? match[0].toUpperCase() : undefined;
}

/** Display name with the optional salutation prefix, e.g. "Ptr. Juan Dela Cruz". */
export function fullName(
  member: Pick<MemberRecord, "title" | "firstName" | "lastName">,
): string {
  return [member.title, member.firstName, member.lastName]
    .filter((part) => part && part.trim())
    .join(" ");
}

export function initials(
  member: Pick<MemberRecord, "firstName" | "lastName">,
): string {
  return `${member.firstName[0] ?? ""}${member.lastName[0] ?? ""}`.toUpperCase();
}

/**
 * The blank-ministry rule. Empty, whitespace or the legacy "Unassigned" label
 * all collapse to `null`, so the UI can render one clean dash.
 */
export function normalizeMinistry(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "unassigned") return null;
  return trimmed;
}

/* ── Validation ──────────────────────────────────────────────────────────── */

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime());
}

export function isValidEmail(value: string): boolean {
  return /^\S+@\S+\.\S+$/.test(value.trim());
}

/** Phone kept permissive: local numbers are written several ways. */
export function isValidPhone(value: string): boolean {
  return /^[\d+()\s-]{7,20}$/.test(value.trim());
}

export type DraftErrors = Partial<Record<keyof MemberDraft, string>>;

/**
 * Validate a draft before it leaves the form. Every message names the field the
 * person has to fix, and dates that are impossible are rejected rather than
 * silently stored.
 */
export function validateMemberDraft(draft: MemberDraft, today: string = localDateIso()): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.firstName.trim()) errors.firstName = "First name is required.";
  if (!draft.lastName.trim()) errors.lastName = "Last name is required.";
  if (draft.email?.trim() && !isValidEmail(draft.email)) errors.email = "Enter a valid email address.";
  if (draft.phone?.trim() && !isValidPhone(draft.phone)) errors.phone = "Enter a valid phone number.";

  const dates: [keyof MemberDraft, string, string][] = [
    ["birthday", draft.birthday ?? "", "Birthday"],
    ["firstVisitDate", draft.firstVisitDate ?? "", "First visit"],
    ["salvationDate", draft.salvationDate ?? "", "Salvation"],
    ["waterBaptismDate", draft.waterBaptismDate ?? "", "Water baptism"],
    ["membershipClassDate", draft.membershipClassDate ?? "", "Membership class"],
  ];
  for (const [key, value, label] of dates) {
    if (!value.trim()) continue;
    if (!isIsoDate(value)) {
      errors[key] = `${label} must be a real date (YYYY-MM-DD).`;
      continue;
    }
    // A milestone cannot be dated in the future — it records what already happened.
    if (value > today) errors[key] = `${label} cannot be in the future.`;
  }

  // Baptism cannot precede salvation for the same person.
  const saved = draft.salvationDate?.trim();
  const baptized = draft.waterBaptismDate?.trim();
  if (saved && baptized && isIsoDate(saved) && isIsoDate(baptized) && baptized < saved) {
    errors.waterBaptismDate = "Water baptism cannot be earlier than salvation.";
  }
  return errors;
}

export function firstDraftError(errors: DraftErrors): string | undefined {
  return Object.values(errors).find((message) => Boolean(message));
}

/* ── Lifecycle tabs, search and metrics ──────────────────────────────────── */

export const lifecycleTabs = ["all", "active", "new_convert", "baptized", "under_care", "inactive_attendance"] as const;
export type LifecycleTab = (typeof lifecycleTabs)[number];

export const lifecycleTabLabels: Record<LifecycleTab, string> = {
  all: "All Members",
  active: "Active",
  new_convert: "New Converts",
  baptized: "Water Baptized",
  under_care: "Under Pastoral Care",
  inactive_attendance: "Inactive Members",
};

/** No check-in for this long means a member counts as inactive. */
export const inactiveAfterMonths = 3;

// The membership lists that earn their own place in the sidebar. Each one is a
// lifecycle view the workspace filters by, and `module` names the church module
// that must be switched on before the link is offered at all - a church without
// Pastoral Care never sees a list it cannot fill.
export const memberViewLinks: { id: LifecycleTab; label: string; module?: string }[] = [
  { id: "all", label: "All Members" },
  { id: "active", label: "Active Members" },
  { id: "new_convert", label: "New Believers" },
  { id: "baptized", label: "Water Baptized" },
  { id: "under_care", label: "Under Pastoral Care", module: "pastoral-care" },
  { id: "inactive_attendance", label: "Inactive Members" },
];

/** The links a church may see: an unlisted module means every link is fine. */
export function visibleMemberViewLinks(enabledModules?: readonly string[]): typeof memberViewLinks {
  return memberViewLinks.filter(
    (entry) => !entry.module || !enabledModules || enabledModules.includes(entry.module),
  );
}

export function matchesLifecycle(member: MemberRecord, tab: LifecycleTab): boolean {
  switch (tab) {
    case "all":
      return true;
    case "active":
      return member.status === "active";
    case "new_convert":
      return member.status === "new_convert";
    case "baptized":
      return Boolean(member.waterBaptismDate?.trim());
    case "under_care":
      return member.status === "under_care";
    case "inactive_attendance":
      // Decided from attendance, which the caller passes in - see matchesInactiveAttendance.
      return false;
  }
}

/**
 * The first day that still counts as "recent". A member whose last check-in is
 * older than this has not attended for the whole window.
 */
export function inactivityWindowStart(today: string = localDateIso()): string {
  const date = new Date(`${today}T00:00:00`);
  date.setMonth(date.getMonth() - inactiveAfterMonths);
  return localDateIso(date);
}

/**
 * No attendance in the last three months. A member who has never checked in
 * counts as inactive too: there is no evidence they ever attended.
 */
export function matchesInactiveAttendance(
  member: Pick<MemberRecord, "permanentMemberNo">,
  lastCheckinByMemberNo: Record<string, string>,
  today: string = localDateIso(),
): boolean {
  const last = lastCheckinByMemberNo[member.permanentMemberNo.toUpperCase()];
  if (!last) return true;
  return last.slice(0, 10) < inactivityWindowStart(today);
}

export function lifecycleCounts(
  members: MemberRecord[],
  lastCheckinByMember: Record<string, string> = {},
): Record<LifecycleTab, number> {
  return {
    all: members.length,
    active: members.filter((m) => matchesLifecycle(m, "active")).length,
    new_convert: members.filter((m) => matchesLifecycle(m, "new_convert")).length,
    baptized: members.filter((m) => matchesLifecycle(m, "baptized")).length,
    under_care: members.filter((m) => matchesLifecycle(m, "under_care")).length,
    inactive_attendance: members.filter((m) => matchesInactiveAttendance(m, lastCheckinByMember)).length,
  };
}

/** Case-insensitive search across name, permanent number, phone and ministry. */
export function matchesQuery(member: MemberRecord, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    member.permanentMemberNo,
    member.title ?? "",
    member.firstName,
    member.lastName,
    member.email ?? "",
    member.phone ?? "",
    normalizeMinistry(member.ministry) ?? "",
    member.servingTitle ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

/* ── Paging ──────────────────────────────────────────────────────────────── */

/**
 * How many members one page of the directory holds.
 *
 * The list used to read the whole roll on every visit, so a church with a
 * thousand members paid for a thousand rows to show one screenful. One page at
 * a time keeps that read small, and the total is fetched separately as a count.
 */
export const memberPageSize = 25;

/** A page number from a URL or a button, clamped to what the roll can hold. */
export function clampPage(page: number | undefined, total: number, pageSize = memberPageSize): number {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const wanted = Math.floor(Number.isFinite(page ?? NaN) ? (page as number) : 1);
  return Math.min(Math.max(1, wanted), last);
}

/** The row window a page covers, written for a SQL LIMIT/OFFSET. */
export function pageWindow(page: number, pageSize = memberPageSize): { limit: number; offset: number } {
  const safePage = Math.max(1, Math.floor(page));
  return { limit: pageSize, offset: (safePage - 1) * pageSize };
}

/**
 * "Showing 26–50 of 312" — the sentence under the list.
 *
 * An empty roll says 0–0 so the line never claims rows that are not there.
 */
export function pageSummary(page: number, total: number, pageSize = memberPageSize): string {
  if (total <= 0) return "No members yet";
  const first = (Math.max(1, page) - 1) * pageSize + 1;
  const last = Math.min(Math.max(1, page) * pageSize, total);
  return `Showing ${first}–${last} of ${total}`;
}

/* ── Merging two rolls ───────────────────────────────────────────────────── */

/**
 * Give every member of a merged roll a number nobody else holds.
 *
 * Two churches under one organization each start their own count, so both may
 * hold `CCOS-2026-00001`. When their rolls are joined into one church the
 * numbers collide, and the database refuses the second row. This works out the
 * survivors and the new numbers before anything is written:
 *
 * - the first holder of a number keeps it, oldest row first;
 * - every later holder is moved past the highest number already in use, taking
 *   the lowest free ones in turn, so no number is ever handed out twice;
 * - a number is never moved to a value that already sits further down the roll,
 *   because that would only create the next collision;
 * - the year of the record being changed is kept, so an old member keeps their
 *   year and gains a new count.
 *
 * Returns [] when the roll is already clean, so the caller can skip the write.
 */
export function renumberPlan(
  rows: { id: string; permanentMemberNo: string; createdAt?: string | undefined }[],
  format: (sequence: number, year: number) => string = formatPermanentMemberNo,
): { id: string; from: string; to: string }[] {
  const ordered = [...rows].sort((a, b) => {
    const left = a.createdAt ?? "";
    const right = b.createdAt ?? "";
    if (left !== right) return left.localeCompare(right);
    return a.id.localeCompare(b.id);
  });

  const number = (row: { permanentMemberNo: string }) => row.permanentMemberNo.trim().toUpperCase();

  // Pass one: whoever arrives first keeps the number they already print.
  const keeper = new Map<string, string>();
  for (const row of ordered) {
    const value = number(row);
    if (value && !keeper.has(value)) keeper.set(value, row.id);
  }

  // Every number on the roll stays reserved, so a moved member can never be
  // given one that another row is still holding.
  const taken = new Set(keeper.keys());
  let next = nextSequenceFrom([...taken]);

  const plan: { id: string; from: string; to: string }[] = [];
  for (const row of ordered) {
    const value = number(row);
    if (value && keeper.get(value) === row.id) continue;

    let candidate = format(next, yearOf(row.permanentMemberNo)).toUpperCase();
    while (taken.has(candidate)) {
      next += 1;
      candidate = format(next, yearOf(row.permanentMemberNo)).toUpperCase();
    }
    next += 1;
    taken.add(candidate);
    plan.push({ id: row.id, from: row.permanentMemberNo, to: candidate });
  }

  return plan;
}

function yearOf(memberNo: string): number {
  const match = memberNo.match(/CCOS-(\d{4})/);
  return match?.[1] ? Number(match[1]) : 2026;
}

export function filterMembers(
  members: MemberRecord[],
  options: {
    query?: string;
    tab?: LifecycleTab;
    ministry?: string | null;
    lastCheckinByMember?: Record<string, string>;
  } = {},
): MemberRecord[] {
  const { query = "", tab = "all", ministry = null, lastCheckinByMember = {} } = options;
  return members.filter((member) => {
    if (tab === "inactive_attendance") {
      if (!matchesInactiveAttendance(member, lastCheckinByMember)) return false;
    } else if (!matchesLifecycle(member, tab)) return false;
    if (ministry && normalizeMinistry(member.ministry) !== ministry) return false;
    return matchesQuery(member, query);
  });
}

/** Ministries actually in use, so the filter never lists an empty department. */
export function ministryOptions(members: MemberRecord[]): string[] {
  const names = new Set<string>();
  for (const member of members) {
    const ministry = normalizeMinistry(member.ministry);
    if (ministry) names.add(ministry);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

export type MemberMetrics = {
  total: number;
  active: number;
  activePercent: number;
  newConverts: number;
  baptized: number;
  baptizedPercent: number;
};

function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

export function memberMetrics(members: MemberRecord[]): MemberMetrics {
  const total = members.length;
  const active = members.filter((m) => m.status === "active").length;
  const newConverts = members.filter((m) => m.status === "new_convert").length;
  const baptized = members.filter((m) => Boolean(m.waterBaptismDate?.trim())).length;
  return {
    total,
    active,
    activePercent: percent(active, total),
    newConverts,
    baptized,
    baptizedPercent: percent(baptized, total),
  };
}

/** Milestones in the order the timeline shows them. */
export function spiritualMilestones(
  member: MemberRecord,
): { key: string; label: string; date?: string | undefined }[] {
  return [
    { key: "first-visit", label: "First visit", date: member.firstVisitDate },
    { key: "salvation", label: "Salvation", date: member.salvationDate },
    { key: "baptism", label: "Water baptism", date: member.waterBaptismDate },
    { key: "class", label: "Membership class", date: member.membershipClassDate },
  ];
}

export const milestoneBadge = {
  baptized: "💧 Baptized",
  saved: "✝️ Saved",
  pending: "⏳ Pending",
} as const;

export function milestoneBadgeOf(member: MemberRecord): string {
  if (member.waterBaptismDate?.trim()) return milestoneBadge.baptized;
  if (member.salvationDate?.trim()) return milestoneBadge.saved;
  return milestoneBadge.pending;
}

/* ── Permissions (RBAC matrix) ───────────────────────────────────────────── */

/**
 * The roles the membership RBAC matrix recognises. `deacon` and
 * `general-staff` are not in the shared catalog (they hold no module write power
 * beyond notes), so they are defined here next to the matrix that uses them.
 */
export const actingRoles = [
  { id: "platform-super-admin", name: "Platform Super Admin" },
  { id: "church-admin", name: "Church Admin" },
  { id: "senior-pastor", name: "Senior Pastor" },
  { id: "associate-pastor", name: "Associate Pastor" },
  { id: "ministry-leader", name: "Department Head" },
  { id: "deacon", name: "Deacon / Pastoral Care" },
  { id: "general-staff", name: "General Staff" },
] as const;

type MembershipAccess = {
  read: boolean;
  pastoral: boolean;
  edit: boolean;
  editNotesOnly: boolean;
  delete: boolean;
};

/** The spec's RBAC table, written once so the server and the UI agree. */
const matrix: Record<string, MembershipAccess> = {
  "platform-super-admin": { read: true, pastoral: true, edit: true, editNotesOnly: false, delete: true },
  "church-admin": { read: true, pastoral: true, edit: true, editNotesOnly: false, delete: true },
  "senior-pastor": { read: true, pastoral: true, edit: true, editNotesOnly: false, delete: true },
  "associate-pastor": { read: true, pastoral: true, edit: true, editNotesOnly: false, delete: false },
  "ministry-leader": { read: true, pastoral: false, edit: false, editNotesOnly: false, delete: false },
  deacon: { read: true, pastoral: true, edit: false, editNotesOnly: true, delete: false },
  "general-staff": { read: true, pastoral: false, edit: false, editNotesOnly: false, delete: false },
};

function modulePermission(roleSlug: string): PermissionLevel {
  const role = sampleRoles.find((entry) => entry.id === roleSlug);
  return role?.permissions["membership"] ?? { read: false, write: false, delete: false };
}

function accessOf(roleSlug: string): MembershipAccess {
  const explicit = matrix[roleSlug];
  if (explicit) return explicit;
  // Any other catalog role follows its membership permission level.
  const level = modulePermission(roleSlug);
  return {
    read: level.read,
    pastoral: level.read && level.delete,
    edit: level.write,
    editNotesOnly: false,
    delete: level.delete,
  };
}

export function canReadDirectory(roleSlug: string): boolean {
  return accessOf(roleSlug).read;
}

export function canViewPastoralNotes(roleSlug: string): boolean {
  return accessOf(roleSlug).pastoral;
}

export function canEditMember(roleSlug: string): boolean {
  return accessOf(roleSlug).edit;
}

/** A deacon may only update the pastoral log, nothing else on the record. */
export function canEditNotesOnly(roleSlug: string): boolean {
  return accessOf(roleSlug).editNotesOnly;
}

export function canArchiveMember(roleSlug: string): boolean {
  return accessOf(roleSlug).delete;
}

/** Fields a role is allowed to write. Everything else is stripped server-side. */
export function allowedFields(roleSlug: string): (keyof MemberDraft)[] | "notes-only" | "all" {
  const access = accessOf(roleSlug);
  if (access.edit) return "all";
  if (access.editNotesOnly) return "notes-only";
  return [];
}

export const directoryDeniedMessage =
  "This role cannot open the membership directory. Ask a Church Admin for access.";
export const editDeniedMessage =
  "This role cannot edit member records. Ask a Church Admin for access.";
export const archiveDeniedMessage =
  "This role cannot archive members. Ask a Church Admin for access.";

export function roleLabel(roleSlug: string): string {
  return actingRoles.find((entry) => entry.id === roleSlug)?.name ?? roleSlug;
}

/* ── Formatting ──────────────────────────────────────────────────────────── */

export function localDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Drop the folded copies of a person from the rows in view.
 *
 * Joining two records leaves the loser's roll row in place: archived, still
 * pointing at the same person as the survivor, kept so nothing about the record
 * is thrown away. It is not a second person. While that human is live on a roll
 * already in view, the archived copy must not be listed beside them — which is
 * exactly what made one member read as two.
 *
 * Only a copy is dropped. An archived record whose person is live nowhere in
 * view is a real archive and stays, so the office keeps its history.
 */
export function dropFoldedTombstones<
  T extends { id: string; status: string; globalPersonId?: string | null },
>(rows: T[]): T[] {
  const live = new Set(
    rows
      .filter((row) => row.status !== "archived" && row.globalPersonId)
      .map((row) => row.globalPersonId as string),
  );
  return rows.filter(
    (row) =>
      !(row.status === "archived" && row.globalPersonId && live.has(row.globalPersonId)),
  );
}
