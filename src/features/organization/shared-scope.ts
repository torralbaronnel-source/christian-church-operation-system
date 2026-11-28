// What a church's screens actually read: its own rows, or its own plus its
// sisters' in the same organization.
//
// This file is the missing link between two things that already existed:
//
//   - `organizationAccess` decides whether a person may *act* in a sister
//     church. That was built, and it works.
//   - every list read filtered one `church_id`, so nothing ever *looked* shared.
//
// A centralized organization whose policy allows it is one database with two
// wings, and the wings are meant to be read together. This decides that scope,
// purely, so the reads and the screen that explains them cannot disagree.
//
// The four models, in the order they matter:
//
//   centralized — the parent decides, so its units are read as one register.
//   federated   — units may differ, so a sister is included only when it opted
//                 in to sharing this subject.
//   hybrid      — same as federated: a unit that set its own rule is included,
//                 one that left it alone is not.
//   independent — a church on its own. Never shared, whatever else is set.
//
// A restriction always wins: a parent that closed a subject, or a unit that
// closed it to itself, is never read across.

import { isGovernanceModel, type GovernanceModel } from "./organization-directory";

/** One church, reduced to what the scope needs. */
export type ScopeChurch = {
  churchId: string;
  name: string;
  slug: string;
  /** Anything but `active` is left out of a shared read. */
  status?: string | null;
  organizationId?: string | null;
};

export type SharedScopeInput = {
  /** The church whose portal is open. Always included. */
  churchId: string;
  governance?: string | null;
  organizationId?: string | null;
  /** Every candidate church. Ones in another organization are ignored. */
  churches: readonly ScopeChurch[];
  /** The organization closed this subject below it. */
  parentRestricted?: boolean;
  /** Units that closed this subject to themselves. */
  restrictedChurchIds?: readonly string[];
  /** Units that set their own rule, which is how a federation opts in. */
  optedInChurchIds?: readonly string[];
  /**
   * The subject belongs to one church alone, so no sister is ever read with it.
   *
   * Set from the same rule a request consults, so a closed subject cannot be
   * shut on one path and open on the other.
   */
  ownChurchOnly?: boolean;
};

export type SharedScope = {
  /** The churches a read may span, the open one first. Never empty. */
  churchIds: string[];
  /** Their names, in the same order, for a sentence on screen. */
  churchNames: string[];
  /** True when a read spans more than the open church. */
  shared: boolean;
  /** One line a screen can print without inventing wording. */
  label: string;
  /** Why the scope is what it is, for the console and for a refusal. */
  reason: string;
};

function modelOf(governance: string | null | undefined): GovernanceModel {
  return isGovernanceModel(governance ?? "") ? (governance as GovernanceModel) : "centralized";
}

/** Plain wording for the strip above a shared list. */
export function sharedScopeLabel(scope: SharedScope): string {
  if (!scope.shared) return scope.label;
  return `${scope.label} - ${scope.churchNames.join(", ")}`;
}

/**
 * The churches one portal's lists read.
 *
 * `own` is always first and always present, so a caller can print "this church"
 * without checking for an empty list, and a refused or unconfigured case
 * degrades to exactly the behaviour that existed before sharing.
 */
export function sharedScope(input: SharedScopeInput): SharedScope {
  const own = input.churchId?.trim() ?? "";
  const ownRow = input.churches.find((row) => row.churchId === own);
  const ownName = ownRow?.name ?? "This church";

  const alone = (reason: string, label: string): SharedScope => ({
    churchIds: own ? [own] : [],
    churchNames: [ownName],
    shared: false,
    label,
    reason,
  });

  if (!own) return { churchIds: [], churchNames: [], shared: false, label: "No church", reason: "No church context" };

  if (input.ownChurchOnly) {
    return alone("That subject belongs to one church alone.", "Own records only");
  }

  const organizationId = input.organizationId?.trim() ?? "";
  if (!organizationId) {
    return alone("This church keeps its own records, with no organization above it.", "Own records only");
  }

  const model = modelOf(input.governance);
  if (model === "independent") {
    return alone("This church runs on its own, so its records are not read with any other.", "Own records only");
  }

  if (input.parentRestricted) {
    return alone("The organization has closed this subject below it.", "Closed by the organization");
  }

  const restricted = new Set((input.restrictedChurchIds ?? []).filter(Boolean));
  const optedIn = new Set((input.optedInChurchIds ?? []).filter(Boolean));
  // A federation must be asked; a centralized network is already one register.
  const needsOptIn = model === "federated" || model === "hybrid";

  const sisters = input.churches
    .filter((row) => row.churchId && row.churchId !== own)
    .filter((row) => (row.organizationId ?? "").trim() === organizationId)
    .filter((row) => (row.status ?? "active").trim().toLowerCase() === "active")
    .filter((row) => !restricted.has(row.churchId))
    .filter((row) => (needsOptIn ? optedIn.has(row.churchId) : true))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (restricted.has(own)) {
    return alone("This church has closed this subject to itself.", "Own records only");
  }

  if (sisters.length === 0) {
    return alone(
      needsOptIn
        ? "No other church in this organization has opted in to sharing this."
        : "No other active church shares this organization.",
      "Own records only",
    );
  }

  return {
    churchIds: [own, ...sisters.map((row) => row.churchId)],
    churchNames: [ownName, ...sisters.map((row) => row.name)],
    shared: true,
    label: `Shared with ${sisters.length} ${sisters.length === 1 ? "church" : "churches"}`,
    reason:
      model === "centralized"
        ? "One centralized organization reads this subject as one register."
        : "These units opted in to sharing this subject.",
  };
}

/** Whether a church id falls inside a resolved scope. */
export function inScope(scope: SharedScope, churchId: string | null | undefined): boolean {
  const id = churchId?.trim() ?? "";
  return Boolean(id) && scope.churchIds.includes(id);
}

/**
 * The name to print beside a row, so a shared list never shows two "Juan Dela
 * Cruz" without saying which church each one belongs to.
 *
 * A single-church list returns `null` on purpose: printing the church beside
 * every row when there is only one is noise, not information.
 */
export function churchTagFor(scope: SharedScope, churchId: string | null | undefined): string | null {
  if (!scope.shared) return null;
  const id = (churchId ?? "").trim();
  const index = scope.churchIds.indexOf(id);
  if (index < 0) return null;
  return scope.churchNames[index] ?? null;
}
