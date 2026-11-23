// Pure types and rules for spiritual milestones and certificates
// (Roadmap v2.8, Phase 3).
//
// Same rule as the other *-directory.ts modules: no database and no React, so
// the rules stay testable on their own:
//   1. a milestone belongs to ONE church and ONE member of that church;
//   2. a baptism cannot happen before the person's decision, and a wedding
//      cannot happen before their baptism;
//   3. a certificate is issued ONCE per milestone and its number is permanent.

/* ── Kinds ───────────────────────────────────────────────────────────────── */

export const milestoneKinds = [
  "decision",
  "baptism",
  "dedication",
  "membership-class",
  "wedding",
] as const;
export type MilestoneKind = (typeof milestoneKinds)[number];

export const milestoneLabels: Record<MilestoneKind, string> = {
  decision: "Decision for Christ",
  baptism: "Water baptism",
  dedication: "Child dedication",
  "membership-class": "Membership class",
  wedding: "Wedding",
};

/** The order a journey normally runs in, used by the timeline. */
export const milestoneOrder: Record<MilestoneKind, number> = {
  decision: 0,
  baptism: 1,
  "membership-class": 2,
  dedication: 3,
  wedding: 4,
};

export function normalizeMilestoneKind(value: string | null | undefined): MilestoneKind {
  const clean = value?.trim().toLowerCase();
  return milestoneKinds.includes(clean as MilestoneKind) ? (clean as MilestoneKind) : "decision";
}

/** Only these kinds can carry a printed certificate in this update. */
export const certifiableKinds: MilestoneKind[] = ["baptism", "dedication", "wedding", "membership-class"];

export function isCertifiable(kind: MilestoneKind): boolean {
  return certifiableKinds.includes(kind);
}

/* ── Records ─────────────────────────────────────────────────────────────── */

export type MilestoneRecord = {
  id: string; // mst_<slug>_<nn>
  churchId: string;
  memberId: string;
  kind: MilestoneKind;
  occurredOn: string; // YYYY-MM-DD
  officiant?: string | undefined;
  location?: string | undefined;
  witness?: string | undefined;
  notes?: string | undefined;
  certificateNo?: string | undefined;
  issuedAt?: string | undefined;
  createdAt?: string | undefined;
};

export type MilestoneDraft = {
  kind: MilestoneKind;
  occurredOn: string;
  officiant?: string | undefined;
  location?: string | undefined;
  witness?: string | undefined;
  notes?: string | undefined;
};

export const emptyMilestoneDraft: MilestoneDraft = { kind: "baptism", occurredOn: "" };

/* ── Identity ────────────────────────────────────────────────────────────── */

export function formatMilestoneId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 26);
  return `mst_${clean}_${String(seq).padStart(3, "0")}`;
}

/**
 * A certificate number inside its church, e.g. `BAP-2026-0007`.
 * The prefix says which kind it is, so a baptism and a wedding never share one.
 */
export function formatCertificateNo(kind: MilestoneKind, seq: number, year: number): string {
  const prefix: Record<MilestoneKind, string> = {
    decision: "DEC",
    baptism: "BAP",
    dedication: "DED",
    "membership-class": "MEM",
    wedding: "WED",
  };
  return `${prefix[kind]}-${year}-${String(seq).padStart(4, "0")}`;
}

/** The year a certificate takes, from the day the step happened. */
export function certificateYear(occurredOn: string): number {
  const parsed = Number(occurredOn.slice(0, 4));
  return Number.isFinite(parsed) && parsed > 1900 ? parsed : new Date().getFullYear();
}

/* ── Validation ──────────────────────────────────────────────────────────── */

export type MilestoneDraftErrors = Partial<Record<keyof MilestoneDraft, string>>;

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function validateMilestoneDraft(draft: MilestoneDraft): MilestoneDraftErrors {
  const errors: MilestoneDraftErrors = {};
  if (!isoDate.test(draft.occurredOn)) errors.occurredOn = "Choose the date this happened.";
  else if (draft.occurredOn > new Date().toISOString().slice(0, 10)) {
    errors.occurredOn = "A milestone cannot be dated in the future.";
  }
  if (draft.officiant && draft.officiant.trim().length > 80) {
    errors.officiant = "Keep the officiant's name under 80 characters.";
  }
  if (draft.location && draft.location.trim().length > 120) {
    errors.location = "Keep the place under 120 characters.";
  }
  if (draft.notes && draft.notes.trim().length > 600) {
    errors.notes = "Keep the notes under 600 characters.";
  }
  return errors;
}

export function firstMilestoneError(errors: MilestoneDraftErrors): string | undefined {
  return Object.values(errors).find((message) => Boolean(message));
}

/**
 * The journey rule: a baptism needs an earlier decision, a wedding needs an
 * earlier baptism. A dedication is the exception — it is for a child who has
 * made no decision yet, so it stands alone.
 */
export function journeyRuleError(
  kind: MilestoneKind,
  occurredOn: string,
  existing: MilestoneRecord[],
): string | undefined {
  if (kind === "baptism") {
    const decision = existing.find((record) => record.kind === "decision");
    if (decision && decision.occurredOn > occurredOn) {
      return "The decision for Christ is dated after this baptism. Fix one of the two dates.";
    }
  }
  if (kind === "wedding") {
    const baptism = existing.find((record) => record.kind === "baptism");
    if (!baptism) return "Record the water baptism before a wedding certificate.";
    if (baptism.occurredOn > occurredOn) return "The baptism is dated after the wedding. Fix one of the two dates.";
  }
  return undefined;
}

/** One milestone may not be recorded twice on the same day for one person. */
export function duplicateRuleError(
  draft: MilestoneDraft,
  existing: MilestoneRecord[],
): string | undefined {
  const clash = existing.find(
    (record) => record.kind === draft.kind && record.occurredOn === draft.occurredOn,
  );
  return clash
    ? `This person already has a ${milestoneLabels[draft.kind].toLowerCase()} on that date.`
    : undefined;
}

/* ── Display ─────────────────────────────────────────────────────────────── */

export function sortMilestones<T extends MilestoneRecord>(records: T[]): T[] {
  return [...records]
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || milestoneOrder[a.kind] - milestoneOrder[b.kind]);
}

/** The next thing this person would normally reach, for the empty state. */
export function nextMilestone(existing: MilestoneRecord[]): MilestoneKind {
  const has = (kind: MilestoneKind) => existing.some((record) => record.kind === kind);
  if (!has("decision")) return "decision";
  if (!has("baptism")) return "baptism";
  if (!has("membership-class")) return "membership-class";
  return "wedding";
}

/** Every issued certificate of a kind, newest first, for the certificates page. */
export function issuedCertificates<T extends MilestoneRecord>(
  records: T[],
  kind: MilestoneKind,
): T[] {
  return records
    .filter((record) => record.kind === kind && record.certificateNo)
    .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
}

/** One line on the timeline: "Water baptism · 12 March 2026 · Ptr. Juan". */
export function milestoneLine(record: MilestoneRecord): string {
  const parts = [milestoneLabels[record.kind], record.occurredOn];
  if (record.officiant) parts.push(record.officiant);
  return parts.join(" · ");
}
