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

/* ── Linking a member list to its families ──────────────────────────────── */

/** Which member belongs to which family, keyed by member id. */
export type MemberHouseholdLinks = Record<string, HouseholdRecord>;

/**
 * The families a member list can be filtered by, as they come from the server.
 * A list of ids is what the URL carries.
 */
export function householdOptions(households: HouseholdRecord[]): { id: string; label: string }[] {
  return [...households]
    .sort((a, b) => a.familyName.localeCompare(b.familyName))
    .map((household) => ({ id: household.id, label: householdSummary(household) }));
}

/**
 * Build the member → family map from the families that came back from the
 * server. Each family lists its own members, so no second query is needed — and
 * a member linked in two families would resolve to the last one seen.
 */
export function memberHouseholdLinks(households: HouseholdRecord[]): MemberHouseholdLinks {
  const links: MemberHouseholdLinks = {};
  for (const household of households) {
    for (const member of household.members) links[member.memberId] = household;
  }
  return links;
}

/**
 * The household filter. `all` keeps every row; `none` keeps the people who are
 * not in any family yet — the ones an admin still has to sort out.
 */
export function matchesHouseholdSelection(
  memberId: string,
  links: MemberHouseholdLinks,
  selection: string,
): boolean {
  const clean = selection.trim();
  if (!clean || clean === "all") return true;
  if (clean === "none") return links[memberId] === undefined;
  return links[memberId]?.id === clean;
}

/** The dependents of a member's own family, so a guardian's check-in can pick
 * them up. Empty when the member has no family or nobody dependent in it. */
export function dependentsOfMember(
  memberId: string,
  links: MemberHouseholdLinks,
): { memberId: string; fullName: string; role: HouseholdRole }[] {
  const household = links[memberId];
  if (!household) return [];
  return householdDependents(household).map((member) => ({
    memberId: member.memberId,
    fullName: member.fullName,
    role: member.householdRole,
  }));
}

/**
 * The dependents of the family a member number belongs to. The check-in desk
 * knows people by their permanent number, not their row id, so it asks here:
 * scan the guardian's pass and the children of the same family come back.
 */
export function dependentsByPermanentNo(
  permanentMemberNo: string,
  households: HouseholdRecord[],
): { memberNo: string; fullName: string; role: HouseholdRole }[] {
  const family = households.find((household) =>
    household.members.some((member) => member.permanentMemberNo === permanentMemberNo),
  );
  if (!family) return [];
  return householdDependents(family)
    .filter((member) => member.permanentMemberNo !== permanentMemberNo)
    .map((member) => ({
      memberNo: member.permanentMemberNo,
      fullName: member.fullName,
      role: member.householdRole,
    }));
}

/* ── Building families from what a member already has ───────────────────── */

/**
 * The family name a member implies, from the household name they typed on their
 * profile. Nothing typed means no family: a person is never filed under a made
 * up name, so "unassigned" stays visible in the member list instead of being
 * quietly buried in a fake household.
 */
export function impliedFamilyName(raw: string | null | undefined): string | undefined {
  const clean = normalizeFamilyName(raw ?? "");
  return clean ? clean : undefined;
}

/** Two people typed into the same family only if their names match inside one
 * church — the same rule the unique index enforces on the table. */
export function sameImpliedFamily(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = impliedFamilyName(a);
  const right = impliedFamilyName(b);
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

/**
 * The role a typed family word means. Only the four known words map; anything
 * else is kept as a relative, which is what the table stores for an unknown
 * role too. A spouse typed by one member is not used to overwrite what the
 * profile already says.
 */
export function impliedHouseholdRole(raw: string | null | undefined): HouseholdRole {
  const clean = raw?.trim().toLowerCase();
  if (!clean) return "relative";
  if (householdRoles.includes(clean as HouseholdRole)) return clean as HouseholdRole;
  if (clean === "husband" || clean === "wife") return "spouse";
  if (clean === "son" || clean === "daughter" || clean === "kid") return "child";
  if (clean === "father" || clean === "mother" || clean === "parent") return "head";
  return "relative";
}

/**
 * Someone to be filed into a family: the typed household name plus the words
 * that decide their role and whether they head the family. This is the shape
 * both the member desk and the sorting sweep produce, so the same rule files
 * them either way.
 */
export type HouseholdCandidate = {
  memberId: string;
  householdName?: string | null | undefined;
  familyRole?: string | null | undefined;
  /** First adult is the head when nobody typed "head" explicitly. */
  civilStatus?: string | null | undefined;
};

/** One planned family, ready to be created with its members attached. */
export type HouseholdPlan = {
  familyName: string;
  headMemberId?: string | undefined;
  members: { memberId: string; role: HouseholdRole }[];
};

/**
 * Every family the candidates imply, in a stable order.
 *
 * Rule 1: members who typed the same family name (case and space insensitive)
 * are one family. Rule 2: one of them is the head — whoever typed "head", or
 * else the first married adult, or else the first adult by name. Nothing else
 * is guessed: two people never join a family they did not both name.
 */
export function planHouseholds(candidates: HouseholdCandidate[]): HouseholdPlan[] {
  const groups = new Map<string, { familyName: string; members: HouseholdCandidate[] }>();
  for (const candidate of candidates) {
    const familyName = impliedFamilyName(candidate.householdName);
    if (!familyName) continue;
    const key = familyName.toLowerCase();
    const group = groups.get(key) ?? { familyName, members: [] };
    group.members.push(candidate);
    groups.set(key, group);
  }

  return [...groups.values()]
    .map((group) => {
      const roles = group.members.map((member) => ({
        memberId: member.memberId,
        role: impliedHouseholdRole(member.familyRole),
      }));
      const typedHead = roles.find((entry) => entry.role === "head");
      const married = group.members.find(
        (member) => (member.civilStatus ?? "").trim().toLowerCase() === "married",
      );
      const headMemberId = typedHead?.memberId ?? married?.memberId ?? group.members[0]?.memberId;
      return {
        familyName: group.familyName,
        headMemberId,
        // One head per family: anyone else who typed the word becomes a spouse,
        // so the roster never shows two people claiming the same place.
        members: roles.map((entry) =>
          entry.memberId === headMemberId ? { ...entry, role: "head" as HouseholdRole } : entry,
        ),
      };
    })
    .sort((a, b) => a.familyName.localeCompare(b.familyName));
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
