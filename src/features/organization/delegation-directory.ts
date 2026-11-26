// Delegating a seat: who may narrow a colleague's reach, and to what.
//
// The governance doc separates three layers of authority and then says the
// important part plainly: a mother church administrator governs the branches
// inside its own organization, and *not* another organization's branches. That
// is the whole rule this file states — a leader may hand out a seat covering
// only what they already administer, and never to themselves.
//
// Seats themselves live in `organizational_memberships`; this module only
// decides whether the seat may be granted, and what it covers, with no database.

import type { OrgLevel } from "./organization-directory";

/** The rungs a leader can hand to a colleague. Platform reach is not one of them. */
export const delegationLevels = ["church", "district"] as const;
export type DelegationLevel = (typeof delegationLevels)[number];

export const delegationLevelLabels: Record<DelegationLevel, string> = {
  church: "One church",
  district: "One district",
};

export function isDelegationLevel(value: unknown): value is DelegationLevel {
  return typeof value === "string" && (delegationLevels as readonly string[]).includes(value);
}

export type DelegationVerdict = { ok: true } | { ok: false; reason: string };

export type DelegationCheck = {
  /** The level of the seat the person asking already holds, when they hold one. */
  actorLevel: OrgLevel | null;
  /** The asking staff member, to refuse a seat granted to themselves. */
  actorStaffId?: string | null;
  /** The colleague receiving the seat. */
  targetStaffId: string;
  /** The rung being granted. */
  level: DelegationLevel;
  /** Every church the granted place covers, as the database resolves it. */
  coveredChurchIds: string[];
  /**
   * Every church inside the asking leader's own reach. `null` means every
   * church, which is what a platform-level seat reaches.
   */
  circleChurchIds: string[] | null;
};

/**
 * Whether a seat may be granted, in plain words.
 *
 * Refused, in this order:
 *   1. nobody holding a seat is asking,
 *   2. the seat would be granted to the asking person themselves,
 *   3. the rung does not exist or covers nothing,
 *   4. a place reaches a church outside the asking leader's own reach,
 *   5. a church-level leader tries to hand out a district.
 */
export function delegationVerdict(input: DelegationCheck): DelegationVerdict {
  if (!input.actorLevel) {
    return {
      ok: false,
      reason: "Your account does not hold a seat, so there is nothing for you to delegate.",
    };
  }

  const target = input.targetStaffId.trim();
  if (!target) return { ok: false, reason: "Choose the staff member who receives this seat." };

  const actor = input.actorStaffId?.trim() ?? "";
  if (actor && actor === target) {
    return {
      ok: false,
      reason: "A seat cannot be granted to yourself. Ask another administrator to grant it.",
    };
  }

  if (input.coveredChurchIds.length === 0) {
    return {
      ok: false,
      reason:
        input.level === "district"
          ? "That district holds no churches yet, so there is nothing to delegate."
          : "That church was not found, so there is nothing to delegate.",
    };
  }

  const circle = input.circleChurchIds;
  if (input.level === "district" && input.actorLevel === "church") {
    return {
      ok: false,
      reason: "A church-level seat can only be passed on as a church seat.",
    };
  }

  if (circle !== null) {
    const outside = input.coveredChurchIds.filter((churchId) => !circle.includes(churchId));
    if (outside.length > 0) {
      return {
        ok: false,
        reason:
          "That place reaches a church outside your own organization. You can only delegate what you administer.",
      };
    }
  }

  return { ok: true };
}

/**
 * How much a seat hands over, for the confirmation line beside the form.
 *
 * A leader granting a seat should see how far it reaches before pressing the
 * button, in the same words whether it covers one church or twelve.
 */
export function coveredReachLabel(coveredChurchIds: string[]): string {
  const count = coveredChurchIds.length;
  if (count === 0) return "No churches yet";
  if (count === 1) return "Reaches 1 church";
  return `Reaches ${count} churches`;
}

/**
 * The seats one leader may grant, given their own level.
 *
 * A platform seat reaches every church, so it may grant either rung; a church
 * seat reaches one church, so only a church seat. The empty case is a person
 * holding no seat — they see no offer at all rather than a form that refuses.
 */
export function grantableLevels(actorLevel: OrgLevel | null): DelegationLevel[] {
  if (!actorLevel) return [];
  if (actorLevel === "church") return ["church"];
  return ["church", "district"];
}

/**
 * What a seat covers of the platform, as one sentence under the name.
 *
 * Used to explain a refusal without naming a database id: a person reads
 * "Grace Manila, a church in another organization" rather than `cch_0041`.
 */
export function delegationScopeSentence(input: {
  level: DelegationLevel;
  placeName: string;
  coveredChurchNames?: string[];
}): string {
  if (input.level === "district") {
    const names = input.coveredChurchNames ?? [];
    if (names.length === 0) return `${input.placeName} holds no churches yet`;
    if (names.length === 1) return `${input.placeName} covers ${names[0]}`;
    return `${input.placeName} covers ${names.length} churches, including ${names[0]}`;
  }
  return `${input.placeName}, one church`;
}
