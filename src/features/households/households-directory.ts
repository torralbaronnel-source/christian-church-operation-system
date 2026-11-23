// Pure types and helpers for Household / Family Units (Roadmap v2.8, Phase 1).
//
// Same rule as the other *-directory.ts modules: no database and no React — just
// types, constants and small pure functions, so the rules stay testable on their
// own:
//   1. a family name belongs to ONE church, so two churches may each keep their
//      own "Dela Cruz" household;
//   2. a household head is always a member of the same church;
//   3. removing a household never removes a person — members fall back to "no
//      household" and keep their record;
// It sets no permission: the server decides who may write.

/* ── Roles inside a family ───────────────────────────────────────────────── */

export const householdRoles = ["head", "spouse", "child", "relative"] as const;
export type HouseholdRole = (typeof householdRoles)[number];

export const householdRoleLabels: Record<HouseholdRole, string> = {
  head: "Head of family",
  spouse: "Spouse",
  child: "Child",
  relative: "Relative",
};

/** A child or a relative is a dependent: they are picked up with the family. */
export function isDependent(role: HouseholdRole): boolean {
  return role === "child" || role === "relative";
}

export function normalizeHouseholdRole(value: string | null | undefined): HouseholdRole {
  const clean = value?.trim().toLowerCase();
  return householdRoles.includes(clean as HouseholdRole) ? (clean as HouseholdRole) : "relative";
}

/* ── Records ─────────────────────────────────────────────────────────────── */

/** A family unit as the portal sees it. */
export type HouseholdRecord = {
  id: string; // hhd_<slug>_<nn>
  churchId: string;
  familyName: string;
  headMemberId?: string | undefined;
  headMemberName?: string | undefined;
  address?: string | undefined;
  notes?: string | undefined;
  /** Members linked to this family, already ordered head first. */
  members: HouseholdMember[];
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
};

/** One person linked to a family unit. */
export type HouseholdMember = {
  memberId: string;
  householdRole: HouseholdRole;
  /** Full name and permanent number, copied so the screen needs no second query. */
  fullName: string;
  permanentMemberNo: string;
};

/** What the form submits when a family is created or renamed. */
export type HouseholdDraft = {
  familyName: string;
  address?: string | undefined;
  notes?: string | undefined;
  headMemberId?: string | undefined;
};

export type HouseholdChange = Partial<HouseholdDraft>;

export const emptyHouseholdDraft: HouseholdDraft = { familyName: "" };

/* ── Identity helpers ────────────────────────────────────────────────────── */

/** A stable id inside its church, e.g. `hhd_gnccc_001`. */
export function formatHouseholdId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 26);
  return `hhd_${clean}_${String(seq).padStart(3, "0")}`;
}

/** Display name with the optional salutation prefix, e.g. "Ptr. Juan Dela Cruz". */
export function fullNameOf(person: { title?: string | null; firstName: string; lastName: string }): string {
  return [person.title, person.firstName, person.lastName]
    .filter((part) => part && String(part).trim())
    .join(" ");
}

/** Family names are compared without case or runs of space, so "Dela  Cruz" and
 * "dela cruz" are the same family inside one church. */
export function normalizeFamilyName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function sameFamilyName(a: string, b: string): boolean {
  return normalizeFamilyName(a).toLowerCase() === normalizeFamilyName(b).toLowerCase();
}

/* ── Validation ──────────────────────────────────────────────────────────── */

export type HouseholdDraftErrors = Partial<Record<keyof HouseholdDraft, string>>;

export function validateHouseholdDraft(draft: HouseholdDraft): HouseholdDraftErrors {
  const errors: HouseholdDraftErrors = {};
  const name = normalizeFamilyName(draft.familyName);
  if (!name) errors.familyName = "Family name is required.";
  else if (name.length > 60) errors.familyName = "Keep the family name under 60 characters.";
  return errors;
}

export function firstHouseholdDraftError(errors: HouseholdDraftErrors): string | undefined {
  return Object.values(errors).find((message) => Boolean(message));
}

/* ── Display helpers ─────────────────────────────────────────────────────── */

const roleOrder: Record<HouseholdRole, number> = { head: 0, spouse: 1, child: 2, relative: 3 };

/** Head first, then spouse, children and relatives, then by name. */
export function sortHouseholdMembers(members: HouseholdMember[]): HouseholdMember[] {
  return [...members].sort(
    (a, b) => roleOrder[a.householdRole] - roleOrder[b.householdRole] || a.fullName.localeCompare(b.fullName),
  );
}

/** The head row is the person whose name the family is known by. */
export function householdHead(household: HouseholdRecord): HouseholdMember | undefined {
  return household.members.find((member) => member.householdRole === "head");
}

/** One line for a list row: "Dela Cruz family · 5 members". */
export function householdSummary(household: HouseholdRecord): string {
  const count = household.members.length;
  return `${household.familyName} family · ${count} ${count === 1 ? "member" : "members"}`;
}

export function householdSize(household: HouseholdRecord): number {
  return household.members.length;
}

/** Children and relatives of a household — the ones Kids Church pairs with a
 * guardian's pass. Empty when nobody dependent is linked yet. */
export function householdDependents(household: HouseholdRecord): HouseholdMember[] {
  return sortHouseholdMembers(household.members.filter((member) => isDependent(member.householdRole)));
}

export function matchesHouseholdQuery(household: HouseholdRecord, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    household.familyName,
    household.address ?? "",
    household.notes ?? "",
    household.headMemberName ?? "",
    ...household.members.map((member) => `${member.fullName} ${member.permanentMemberNo}`),
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}
