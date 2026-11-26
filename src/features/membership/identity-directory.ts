// The rules behind the identity registry, kept free of any database import so
// they can be proved without one.
//
// The problem these rules answer: `CCOS-2026-00001` is a church's own count, so
// three churches may each hand it to a different person. The identity behind a
// pass is what tells them apart, and the sheet an office reads has to say which
// of those people a card belongs to and whether the card still works.

/** How many people one page lists, so a page can never read the whole registry. */
export const identityPageSize = 40;

/** A readable line for the person: their title and names, and nothing else. */
export function displayNameOf(row: {
  title?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  return [row.title, row.firstName, row.lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * The sentence under a pass, chosen from the person's state rather than their
 * history.
 *
 * A person whose identity was rolled into another is the same human being, so
 * the row keeps showing them; the wording says which identity it now answers
 * to, so an office reading the sheet is never misled into thinking two people
 * exist where there is one.
 */
export function passStateOf(input: {
  status: string;
  mergedIntoId?: string | null;
  liveTokens: number;
}): { label: string; tone: "active" | "revoked" | "merged" } {
  if (input.status === "merged" || input.mergedIntoId) {
    return { label: "Rolled into another identity", tone: "merged" };
  }
  if (input.status === "erased") return { label: "Erased", tone: "revoked" };
  if (input.liveTokens > 0) return { label: "Has a working pass", tone: "active" };
  return { label: "No pass issued", tone: "revoked" };
}

/** Everything the sheet may be narrowed to. */
export const identityFilters = ["all", "with-pass", "without-pass", "merged"] as const;
export type IdentityFilter = (typeof identityFilters)[number];

/** A value that came off the wire, made safe: anything unknown reads as `all`. */
export function filterFrom(value: string | undefined): IdentityFilter {
  return (identityFilters as readonly string[]).includes(value ?? "")
    ? (value as IdentityFilter)
    : "all";
}

/** Does a search box narrow to this person? A name or a number, never a church. */
export function matchesIdentityQuery(
  row: { displayName: string; memberNo: string },
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    row.displayName.toLowerCase().includes(needle) ||
    row.memberNo.toLowerCase().includes(needle)
  );
}

/** Should this row survive the chosen chip? */
export function passesFilter(
  row: { livePass: boolean; status: string },
  filter: IdentityFilter,
): boolean {
  if (filter === "with-pass") return row.livePass;
  if (filter === "without-pass") return !row.livePass && row.status === "No pass issued";
  if (filter === "merged") return row.status === "Rolled into another identity";
  return true;
}

/** One row of the sheet. */
export type IdentityRow = {
  identityId: string;
  displayName: string;
  memberNo: string;
  churchName: string;
  churchSlug: string;
  status: string;
  livePass: boolean;
};

/* ── Rolling two identities into one ──────────────────────────────────────── */

/**
 * May these two identities be called one person?
 *
 * Pure on purpose: the caller has already looked both up, this decides whether
 * the link is allowed and what the office should be told. Deliberately strict,
 * because a wrong link silently hands one church's member another church's
 * history, and that is the mistake nobody notices until it matters.
 */
export function linkVerdict(input: {
  sourceId: string;
  targetId: string;
  sourceChurches: string[];
  targetChurches: string[];
  sourceAlreadyLinked: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const source = input.sourceId.trim();
  const target = input.targetId.trim();
  if (!source || !target) return { ok: false, reason: "Choose both people." };

  // A person rolled into themselves is not a merge, it is a bug.
  if (source === target) {
    return { ok: false, reason: "Those are the same person. Nothing to join." };
  }
  if (input.sourceAlreadyLinked) {
    return {
      ok: false,
      reason: "That person has already been joined to another identity. Undo that link first.",
    };
  }

  // The same human being cannot be twice on one church's roll: that would put
  // two rows in front of the same church and make a scan ambiguous again.
  const shared = input.sourceChurches.filter((church) =>
    input.targetChurches.includes(church),
  );
  if (shared.length > 0) {
    return {
      ok: false,
      reason: `Both identities already belong to ${shared[0]}. Two rows for one person in one church is never right.`,
    };
  }

  return { ok: true };
}

/** How the sheet describes a person who was joined to another. */
export function linkedIntoLabel(mergedIntoId: string): string {
  return `Joined to ${mergedIntoId}`;
}
