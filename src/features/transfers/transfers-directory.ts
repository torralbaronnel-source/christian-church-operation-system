// Pure types and rules for member transfers between churches
// (Roadmap v2.8, Phase 4).
//
// Same rule as the other *-directory.ts modules: no database and no React, so
// the rules stay testable on their own:
//   1. a transfer moves ONE member from ONE church to ONE other church;
//   2. the sending church asks, the receiving church answers — never the reverse;
//   3. every step is recorded, so neither church can claim the person vanished.

export const transferStatuses = [
  "requested",
  "cleared",
  "accepted",
  "declined",
  "cancelled",
] as const;
export type TransferStatus = (typeof transferStatuses)[number];

export const transferStatusLabels: Record<TransferStatus, string> = {
  requested: "Requested",
  cleared: "Cleared by pastor",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
};

export const transferStatusTones: Record<TransferStatus, string> = {
  requested: "bg-amber-50 text-amber-700 border-amber-200",
  cleared: "bg-sky-50 text-sky-700 border-sky-200",
  accepted: "bg-emerald-50 text-emerald-700 border-emerald-200",
  declined: "bg-rose-50 text-rose-700 border-rose-200",
  cancelled: "bg-muted text-muted-foreground border-border",
};

export function normalizeTransferStatus(value: string | null | undefined): TransferStatus {
  const clean = value?.trim().toLowerCase();
  return transferStatuses.includes(clean as TransferStatus) ? (clean as TransferStatus) : "requested";
}

/** A transfer is still moving while it is requested or cleared. */
export function isOpenTransfer(status: TransferStatus): boolean {
  return status === "requested" || status === "cleared";
}

/* ── Records ─────────────────────────────────────────────────────────────── */

export type TransferRecord = {
  id: string; // trf_<slug>_<nn>
  /** The sending church — the tenant that owns the member row. */
  churchId: string;
  fromChurchName: string;
  toChurchId: string;
  toChurchName: string;
  memberId: string;
  memberName: string;
  permanentMemberNo: string;
  reason?: string | undefined;
  status: TransferStatus;
  requestedBy?: string | undefined;
  effectiveOn?: string | undefined;
  clearedBy?: string | undefined;
  clearedAt?: string | undefined;
  decidedBy?: string | undefined;
  decidedAt?: string | undefined;
  decisionNote?: string | undefined;
  createdAt?: string | undefined;
};

export type TransferDraft = {
  memberId: string;
  toChurchId: string;
  reason?: string | undefined;
  effectiveOn?: string | undefined;
};

export const emptyTransferDraft: TransferDraft = { memberId: "", toChurchId: "" };

/* ── Identity ────────────────────────────────────────────────────────────── */

export function formatTransferId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 26);
  return `trf_${clean}_${String(seq).padStart(3, "0")}`;
}

/* ── Rules ───────────────────────────────────────────────────────────────── */

export function validateTransferDraft(draft: TransferDraft): string | undefined {
  if (!draft.memberId.trim()) return "Choose the member who is moving.";
  if (!draft.toChurchId.trim()) return "Choose the church the member is moving to.";
  if (draft.reason && draft.reason.trim().length > 400) return "Keep the reason under 400 characters.";
  if (draft.effectiveOn && !/^\d{4}-\d{2}-\d{2}$/.test(draft.effectiveOn)) {
    return "Choose the date the transfer takes effect.";
  }
  return undefined;
}

/** Only the sending church may clear its own request. */
export function canClear(record: TransferRecord, churchId: string): boolean {
  return record.churchId === churchId && record.status === "requested";
}

/** Only the receiving church may accept or decline. */
export function canDecide(record: TransferRecord, churchId: string): boolean {
  return record.toChurchId === churchId && isOpenTransfer(record.status);
}

/** Only the sending church may cancel, and only before anyone accepted. */
export function canCancel(record: TransferRecord, churchId: string): boolean {
  return record.churchId === churchId && isOpenTransfer(record.status);
}

/** A pastor clears a request before the receiving church may accept it. */
export function clearanceRuleError(record: TransferRecord): string | undefined {
  if (record.status !== "requested") return "This transfer is no longer waiting for clearance.";
  return undefined;
}

/**
 * Accepting needs a cleared request and a member row that is still the sending
 * church's. That is the pastoral clearance step — without it a family could
 * move between churches with nobody vouching for them.
 */
export function acceptanceRuleError(record: TransferRecord): string | undefined {
  if (!isOpenTransfer(record.status)) return "This transfer is already settled.";
  if (record.status !== "cleared") {
    return "The sending pastor must clear this transfer before it can be accepted.";
  }
  return undefined;
}

/** One line for a list row: "Dela Cruz, Juan → Grace Church · cleared". */
export function transferSummary(record: TransferRecord): string {
  return `${record.memberName} → ${record.toChurchName} · ${transferStatusLabels[record.status].toLowerCase()}`;
}

/** Transfers this church can act on now, newest first. */
export function actionableTransfers(records: TransferRecord[], churchId: string): TransferRecord[] {
  return records.filter((record) => canDecide(record, churchId) || canClear(record, churchId));
}

export function sortTransfers(records: TransferRecord[]): TransferRecord[] {
  return [...records].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/* ── The district line ───────────────────────────────────────────────────── */

/**
 * A member may only move to a church in the SAME district.
 *
 * The hierarchy is Region → District → Church, and the district is the group of
 * churches that know each other's people: its pastors vouch for a family moving
 * between them, and a letter of transfer is read inside it. A church outside the
 * district is a different company entirely, however close it looks on a map.
 *
 * Two consequences worth stating, because both are easy to get wrong:
 *   1. A church placed in no district has no sister church, so its list is
 *      empty. That is a placement to fix, never a transfer to force through.
 *   2. The district is read from the database, never from the request: naming
 *      another district in a form must not widen the list.
 */
export function inSameDistrict(
  fromDistrictId: string | null | undefined,
  toDistrictId: string | null | undefined,
): boolean {
  const from = (fromDistrictId ?? "").trim();
  const to = (toDistrictId ?? "").trim();
  return Boolean(from) && from === to;
}

/**
 * Why this church may not receive the member. `undefined` means it may.
 * The wording names the district line, so the church office knows whom to ask
 * before it tries again.
 */
export function destinationRuleError(input: {
  fromChurchName: string;
  fromDistrictName?: string | null | undefined;
  fromDistrictId: string | null | undefined;
  toChurchName: string;
  toDistrictId: string | null | undefined;
}): string | undefined {
  if (inSameDistrict(input.fromDistrictId, input.toDistrictId)) return undefined;
  if (!(input.fromDistrictId ?? "").trim()) {
    return `${input.fromChurchName} is not in a district yet, so it has no sister church to move a member to. Ask the platform team to place it in a district first.`;
  }
  const district = (input.fromDistrictName ?? "").trim();
  return `${input.toChurchName} is outside ${input.fromChurchName}'s district. A member may only move to a church in the same district${district ? ` (${district})` : ""}.`;
}

/** What the desk says when this church has nobody to move a member to. */
export const noDestinationMessage =
  "No other church is in this church's district yet, so there is nowhere to move a member. Ask the platform team to check the district placement.";
