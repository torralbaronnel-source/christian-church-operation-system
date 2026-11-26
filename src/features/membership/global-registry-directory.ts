// The rules behind the Global Registry, kept free of any database import so they
// can be proved without one.
//
// There used to be two console screens over the same people: a central
// membership registry that knew which churches a person belonged to, and an
// identity registry that knew whether their card still worked. Both answered
// questions about the same human being, so an office had to look in two places
// and read two rows to learn one thing. This is the one sheet that answers both.
//
// What it deliberately does NOT do is guess: two churches holding the same
// member number is reported as something to look at, never repaired automatically,
// because merging two people by number or name is the mistake nobody notices.

/** How many people one page lists, so a page can never read the whole platform. */
export const globalPageSize = 60;

/** The chips the sheet may be narrowed to. */
export const globalRegistryFilters = [
  "all",
  "needs-pass",
  "with-pass",
  "linked",
  "shared-number",
] as const;

export type GlobalRegistryFilter = (typeof globalRegistryFilters)[number];

export const globalFilterLabels: Record<GlobalRegistryFilter, string> = {
  all: "Everyone",
  "needs-pass": "Needs a card",
  "with-pass": "Has a card",
  linked: "Rolled up",
  "shared-number": "Shared number",
};

/** A value that came off the wire, made safe: anything unknown reads as `all`. */
export function globalFilterFrom(value: string | undefined): GlobalRegistryFilter {
  return (globalRegistryFilters as readonly string[]).includes(value ?? "")
    ? (value as GlobalRegistryFilter)
    : "all";
}

/** One church's tie to a person: their own record, or a second membership. */
export type GlobalTie = {
  churchId: string;
  name: string;
  memberNo: string;
  /** `own` is the church holding the member row; `affiliated` is an extra tie. */
  tie: "own" | "affiliated";
};

/** One person on the sheet. */
export type GlobalPersonRow = {
  identityId: string;
  displayName: string;
  /** A roll row for this person, used when a card is created from here. */
  memberId: string;
  churchId: string;
  churches: GlobalTie[];
  /** Every number this person is known by. Repeats across churches are normal. */
  numbers: string[];
  /** The pass state in words, e.g. "Has a working pass". */
  status: string;
  livePass: boolean;
  /** Live credentials, so a card can be voided without opening the church portal. */
  liveTokenIds: string[];
  /** Set when this identity was rolled into another, so the sheet says so. */
  linkedTo: string | null;
  /** True when this person's number is also held by somebody else, elsewhere. */
  sharedNumber: boolean;
};

/** Does the search box narrow to this person? A name, a number or a church. */
export function matchesGlobalQuery(row: GlobalPersonRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (row.displayName.toLowerCase().includes(needle)) return true;
  if (row.numbers.some((number) => number.toLowerCase().includes(needle))) return true;
  return row.churches.some((church) => church.name.toLowerCase().includes(needle));
}

/** Should this person survive the chosen chip? */
export function passesGlobalFilter(row: GlobalPersonRow, filter: GlobalRegistryFilter): boolean {
  if (filter === "with-pass") return row.livePass;
  if (filter === "needs-pass") return !row.livePass;
  if (filter === "linked") return row.linkedTo !== null;
  if (filter === "shared-number") return row.sharedNumber;
  return true;
}

/**
 * The numbers held by more than one identity.
 *
 * This is the automated part the office asked for: instead of wondering whether
 * `CCOS-2026-00001` is two people, the sheet marks it. It is reported, never
 * acted on — a matching number is two churches counting from one, not proof that
 * two records are the same human being.
 */
export function sharedNumbersOf(
  people: { identityId: string; numbers: string[] }[],
): Set<string> {
  const holders = new Map<string, Set<string>>();
  for (const person of people) {
    for (const number of person.numbers) {
      const key = number.trim().toUpperCase();
      if (!key) continue;
      const held = holders.get(key) ?? new Set<string>();
      held.add(person.identityId);
      holders.set(key, held);
    }
  }
  const shared = new Set<string>();
  for (const [number, identities] of holders) {
    if (identities.size > 1) shared.add(number);
  }
  return shared;
}

/** How many people each chip would show, so a chip never lies about its count. */
export function globalCounts(rows: GlobalPersonRow[]): Record<GlobalRegistryFilter, number> {
  return {
    all: rows.length,
    "needs-pass": rows.filter((row) => passesGlobalFilter(row, "needs-pass")).length,
    "with-pass": rows.filter((row) => passesGlobalFilter(row, "with-pass")).length,
    linked: rows.filter((row) => passesGlobalFilter(row, "linked")).length,
    "shared-number": rows.filter((row) => passesGlobalFilter(row, "shared-number")).length,
  };
}

/**
 * How a person's reach reads on one line.
 *
 * One church is the ordinary case and says so plainly; a second tie names it,
 * so an administrator sees one person rather than two rows.
 */
export function tieSummary(churches: GlobalTie[]): string {
  const own = churches.find((church) => church.tie === "own");
  const others = churches.filter((church) => church.tie === "affiliated");
  const home = own?.name ?? churches[0]?.name;
  if (!home) return "No church on file";
  if (others.length === 0) return `${home} only`;
  if (others.length === 1) return `${home}, also at ${others[0]!.name}`;
  return `${home}, also at ${others
    .map((church) => church.name)
    .join(", ")}`;
}

/** A readable line for the card page beside a person. */
export function identityCardNote(liveTokens: number): string {
  return liveTokens > 0
    ? `${liveTokens} working card${liveTokens === 1 ? "" : "s"} — hand out or void below.`
    : "No card yet. One is needed before this person can be scanned.";
}

export function filterGlobalPeople(
  rows: GlobalPersonRow[],
  query: string,
  filter: GlobalRegistryFilter,
): GlobalPersonRow[] {
  return rows
    .filter((row) => matchesGlobalQuery(row, query))
    .filter((row) => passesGlobalFilter(row, filter))
    .slice(0, globalPageSize);
}
