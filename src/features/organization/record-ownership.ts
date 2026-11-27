// Who owns a church's records, and what happens to the numbers when a daughter's
// roll is merged into its mother church.
//
// Two things were missing and they are the reason the organization screen felt
// like decoration:
//
//   - `shared-scope.ts` decided what a list *reads*. Nothing decided what the
//     mother church may *write*. Every edit, archive and delete still refused
//     the moment the record's church was not the open one, so the mother church
//     could see its daughter's members and change none of them.
//   - a number is unique only inside one church, so two rolls joined into one
//     would collide. Nothing worked out which numbers adapt.
//
// The rule the church asked for, in its own words: the mother church is the
// owner of everything below it. It may see, edit and archive a daughter's
// records. A daughter may keep working its own roll, and may read what it is
// allowed to read, but it does not own its mother's records.
//
// Numbers adapt; identity does not. A member number is a label a church prints,
// so it may change when rolls are joined. The permanent QR hangs on the global
// person identity, so the card in someone's hand keeps working through any
// renumber.

import { nextSequenceFrom } from "@/features/membership/membership-directory";

/** Why a church may, or may not, change a record it is looking at. */
export type Ownership = {
  owns: boolean;
  /** `own` — the record belongs to the open church. `mother` — it belongs to a
   *  daughter church the open one is mother of. `none` — neither. */
  via: "own" | "mother" | "none";
  /** One plain sentence a server refusal can return as-is. */
  reason: string;
};

/**
 * Does the open church own this record?
 *
 * `recordMotherChurchId` is the id of the church that is mother of the *record's*
 * church, or null when it is a daughter of nobody. Pass it from the stored
 * relationship rows rather than from the request.
 */
export function recordOwnership(input: {
  viewerChurchId: string;
  recordChurchId: string;
  recordMotherChurchId?: string | null;
  viewerName?: string;
}): Ownership {
  const viewer = input.viewerChurchId?.trim() ?? "";
  const record = input.recordChurchId?.trim() ?? "";
  const mother = input.recordMotherChurchId?.trim() ?? "";
  const name = input.viewerName?.trim() || "This church";

  if (!viewer || !record) {
    return { owns: false, via: "none", reason: "No church context for this record." };
  }
  if (viewer === record) {
    return { owns: true, via: "own", reason: "This record belongs to this church." };
  }
  if (mother && mother === viewer) {
    return {
      owns: true,
      via: "mother",
      reason: `${name} is the mother church of this record's church.`,
    };
  }
  return {
    owns: false,
    via: "none",
    reason: "That record belongs to another church, and this church is not its mother church.",
  };
}

/**
 * Give every member of a merged roll a number nobody in the mother church holds.
 *
 * The mother church keeps every number it already prints — it is the owner, and
 * its roll is the one being joined *to*. A daughter's member keeps their number
 * when it is free, and moves to the next free number when it is not, keeping
 * their own year so an older member still reads as older. Nothing is reused and
 * nothing is deleted.
 *
 * Returns [] when the daughter's numbers are all free, so the caller can skip
 * the renumbering write entirely.
 */
export function mergeNumberPlan(input: {
  mother: readonly { id: string; permanentMemberNo: string }[];
  daughter: readonly { id: string; permanentMemberNo: string }[];
  format?: (sequence: number, year: number) => string;
}): { id: string; from: string; to: string }[] {
  const format = input.format ?? defaultFormat;
  const clean = (value: string) => (value ?? "").trim().toUpperCase();

  // The mother's roll is reserved in full, so no incoming member can be handed a
  // number another row is still holding.
  const motherNumbers = new Set<string>();
  for (const row of input.mother) {
    const value = clean(row.permanentMemberNo);
    if (value) motherNumbers.add(value);
  }
  const taken = new Set<string>(motherNumbers);

  // A daughter's number that is free in the mother church is reserved before any
  // move is planned. Without this, a moved member could be handed 00003 and then
  // push out the member who already prints 00003 — the list order deciding who
  // keeps their number, which is not a rule anybody could defend.
  for (const row of input.daughter) {
    const value = clean(row.permanentMemberNo);
    if (value && !motherNumbers.has(value)) taken.add(value);
  }

  let next = nextSequenceFrom([...taken]);
  const plan: { id: string; from: string; to: string }[] = [];

  for (const row of input.daughter) {
    const value = clean(row.permanentMemberNo);
    // A free number is kept as it is: a member who prints 00003 still prints it.
    if (value && !motherNumbers.has(value)) continue;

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

/** A roll row, reduced to what deciding "is this person already here" needs. */
export type RollRow = {
  id: string;
  permanentMemberNo: string;
  globalPersonId?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  status?: string | null;
};

/**
 * Split a daughter's roll into the people who must move and the people the
 * mother church already holds.
 *
 * One human can be registered at both churches — the mother church's own admin
 * who also serves at the daughter, for example. `folded` answers which identity
 * each row really is, so a pair the platform already knows is one human is caught
 * here instead of being moved across and appearing twice on one roll.
 *
 * A shared address is named but never acted on. Two records that merely look
 * alike are the office's decision, never the platform's guess.
 */
export function mergeRollSplit(input: {
  mother: RollRow[];
  daughter: RollRow[];
  folded: Map<string, string>;
}): { moving: RollRow[]; alreadyHere: { row: RollRow; motherNo: string }[]; sameAddress: string[] } {
  const identityOf = (row: RollRow) =>
    row.globalPersonId ? (input.folded.get(row.globalPersonId) ?? row.globalPersonId) : null;

  const motherByIdentity = new Map<string, RollRow>();
  for (const row of input.mother) {
    const identityId = identityOf(row);
    if (identityId) motherByIdentity.set(identityId, row);
  }

  const alreadyHere: { row: RollRow; motherNo: string }[] = [];
  const moving: RollRow[] = [];
  for (const row of input.daughter) {
    // A row an earlier merge already folded is neither moved again nor counted.
    if (row.status === "archived") continue;
    const identityId = identityOf(row);
    const holder = identityId ? motherByIdentity.get(identityId) : undefined;
    if (holder) alreadyHere.push({ row, motherNo: holder.permanentMemberNo });
    else moving.push(row);
  }

  const sameAddress = moving
    .filter((row) => {
      const mail = row.email?.trim().toLowerCase();
      if (!mail) return false;
      return input.mother.some((mother) => mother.email?.trim().toLowerCase() === mail);
    })
    .map((row) => `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim());

  return { moving, alreadyHere, sameAddress };
}

/** A grouped sentence for the console, without the screen inventing wording. */
export function mergeSummary(input: {
  daughterName: string;
  motherName: string;
  members: number;
  kept: number;
  moved: number;
  /** People the mother church already held: recorded once, not twice. */
  folded?: number;
  /** Records sharing one address with a row already on the mother's roll. */
  sameAddress?: string[];
}): string {
  const daughter = input.daughterName.trim() || "The daughter church";
  const mother = input.motherName.trim() || "its mother church";
  const people = input.members === 1 ? "1 member" : `${input.members} members`;

  if (!input.members) return `${daughter} has nobody on its roll to move.`;

  const folded = input.folded ?? 0;
  const foldedNote = folded
    ? ` ${folded === 1 ? "1 person was" : `${folded} people were`} already on ${mother}'s roll, so they were kept once rather than added twice.`
    : "";
  const shared = input.sameAddress ?? [];
  const sameNote = shared.length
    ? ` ${shared.join(", ")} share an address with a record already on ${mother}'s roll — open Global Registry and join them if they are the same person.`
    : "";

  // `kept` means "moved across and kept the number they print"; `folded` means
  // "never moved, because this church already holds them". Reading `moved` alone
  // conflated the two: a merge where 14 people moved unchanged and 1 was folded
  // claimed that all 15 were already here, which is the opposite of what happened.
  const arriving = input.kept + input.moved;
  if (!arriving) {
    return `${people} on ${daughter}'s roll: all of them are already on ${mother}'s roll, so nobody was added twice.${sameNote}`;
  }

  const movedPhrase = arriving === 1 ? "1 member moved" : `${arriving} members moved`;
  if (!input.moved) {
    return `${movedPhrase} into ${mother}, each keeping the number they already print, so none changed.${foldedNote}${sameNote}`;
  }
  const changes = input.moved === 1 ? "1 number changed" : `${input.moved} numbers changed`;
  return `${movedPhrase} into ${mother}; ${input.kept} kept their number and ${changes}. Their passes still work.${foldedNote}${sameNote}`;
}

const defaultFormat = (sequence: number, year: number) =>
  `CCOS-${year}-${String(sequence).padStart(5, "0")}`;

function yearOf(memberNo: string): number {
  const match = (memberNo ?? "").match(/CCOS-(\d{4})/);
  return match?.[1] ? Number(match[1]) : 2026;
}
