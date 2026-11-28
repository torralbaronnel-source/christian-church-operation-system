// The platform owner's record eraser: which rows may be deleted one person at a
// time, how the delete is pinned so it can never reach past that person, and the
// phrase an operator must type first.
//
// Kept free of the database so the console, the endpoint and the tests read one
// copy. The list below is the whole authority: a table that is not named here can
// never be deleted through this door, because the table name goes into the SQL as
// an identifier and an identifier cannot be a bound parameter.

/** How a row is tied to the person it belongs to. */
export type EraserPersonKey = {
  /** The column that holds the person. */
  column: string;
  /** What an operator calls that value on screen. */
  label: string;
  /** The hint under the field. */
  hint: string;
};

/**
 * How a table names the church that owns the person's record.
 *
 * `church_id` — the row sits in the church the person belongs to.
 * `rollChurch` — the row records *which roll* was present, so a member of a
 * daughter church keeps her own number and her own roll even at the mother
 * church's service. Pinning the roll finds every appearance of one person and
 * still cannot reach a different person who happens to print the same number.
 */
export type EraserChurchScope = "church_id" | "rollChurch";

export type ErasableRecord = {
  /** The name the screen and the audit line use. */
  id: string;
  /** The real table. Checked against this list before it reaches any SQL. */
  table: string;
  /** What the rows are, in plain words. */
  label: string;
  /** What deleting them means, said honestly. */
  blurb: string;
  person: EraserPersonKey;
  churchScope: EraserChurchScope;
};

const rollNumber: EraserPersonKey = {
  column: "member_no",
  label: "roll number",
  hint: "The number printed on their QR pass, for example CCOS-2026-00016.",
};

const memberId: EraserPersonKey = {
  column: "member_id",
  label: "member id",
  hint: "The member's record id, starting with mbr_.",
};

const personId: EraserPersonKey = {
  column: "person_id",
  label: "person id",
  hint: "The portal account id, starting with per_.",
};

/**
 * What may be deleted, one person at a time.
 *
 * Each entry is a table whose rows carry an exact person reference, so the delete
 * needs no guessing: no matching on a name, never on a phone number, never on a
 * row that happens to look like somebody else's.
 */
export const erasableRecords: ErasableRecord[] = [
  {
    id: "attendance",
    table: "event_checkins",
    label: "Attendance check-ins",
    blurb:
      "Every time this person was marked present, at their own church and at any sister church's service they visited.",
    person: rollNumber,
    churchScope: "rollChurch",
  },
  {
    id: "milestones",
    table: "member_milestones",
    label: "Milestones and certificates",
    blurb: "Dedications, baptisms, weddings and membership classes recorded for this member.",
    person: memberId,
    churchScope: "church_id",
  },
  {
    id: "prayer",
    table: "prayer_requests",
    label: "Prayer requests from their account",
    blurb:
      "Prayer needs this person sent while signed in. A need typed by an usher under another name is not matched here.",
    person: personId,
    churchScope: "church_id",
  },
];

/**
 * Tables this door deliberately does not open, and why.
 *
 * A member's own roll row is erased through the privacy desk, which keeps the
 * roll number and the giving totals; money stays in the ledger; an audit line is
 * evidence and outlives the church it describes. Naming them here means their
 * absence later reads as a decision on the record, not a forgotten table.
 */
export const eraserExcludedTables: { table: string; reason: string }[] = [
  {
    table: "church_members",
    reason:
      "The person's own roll row. Erase them through the Privacy desk, which keeps the roll number and the giving totals an audit needs.",
  },
  {
    table: "member_giving_records",
    reason:
      "Money. Deleting a giving row leaves the ledger and the fund totals unbalanced; reverse the entry in Finance instead.",
  },
  {
    table: "finance_transactions",
    reason: "The double-entry ledger. A row removed here breaks the trial balance, so it is reversed, never deleted.",
  },
  {
    table: "audit_logs",
    reason: "Evidence of who did what. The platform's record must outlive the church and the person it describes.",
  },
  {
    table: "platform_settings",
    reason: "One platform-wide row every church shares, so it is never a tenant record.",
  },
];

/** The record the screen asked for, or null when the name is not one of ours. */
export function erasableRecord(id: string): ErasableRecord | null {
  return erasableRecords.find((record) => record.id === id) ?? null;
}

/**
 * Refuse a table name that is not one of this file's own.
 *
 * The table goes into the SQL as an identifier, so the list is the guarantee:
 * anything outside it is a bug worth failing loudly on rather than a string
 * worth trusting.
 */
function assertErasableTable(table: string): void {
  if (!erasableRecords.some((record) => record.table === table)) {
    throw new Error(`Unknown erasable table: ${table}`);
  }
}

/**
 * Only the Platform Owner may erase records.
 *
 * Deliberately narrower than the console's read and write permissions: an Admin
 * provisions churches and may edit records, but the one action that destroys
 * evidence is the Owner's alone. Written as a rule so a test can hold both the
 * allowed case and the refused case.
 */
export function mayErasePlatformRecords(platformRole: string | null | undefined): boolean {
  return (platformRole ?? "").trim().toLowerCase() === "owner";
}

export type EraserScope = {
  /** The church that owns the person's record — the roll their number belongs to. */
  churchId: string;
  /** Their roll number, member id or person id, depending on the record. */
  personRef: string;
};

/**
 * The WHERE clause for one delete, with `?` placeholders in the order
 * `eraserArgs` returns them.
 *
 * Both halves are always present: the church that owns the person, and the
 * person's own reference. A clause without the person reference would delete
 * every attendance record in the church at once, so it is built here rather than
 * assembled by a caller.
 */
export function eraserWhere(record: ErasableRecord, scope: EraserScope): { clause: string; placeholders: number } {
  assertErasableTable(record.table);
  const person = `"${record.table}"."${record.person.column}" = ?`;
  if (record.churchScope === "rollChurch") {
    // A row written before the roll column existed carries the person's own
    // church instead, so it is still matched — and never a row from anywhere
    // else, because the fallback is pinned to the same church the roll names.
    return {
      clause: `(${person}) AND ("${record.table}"."member_church_id" = ? OR ("${record.table}"."member_church_id" IS NULL AND "${record.table}".church_id = ?))`,
      placeholders: 3,
    };
  }
  return { clause: `"${record.table}".church_id = ? AND ${person}`, placeholders: 2 };
}

/** The bound values for `eraserWhere`, in the same order. */
export function eraserArgs(record: ErasableRecord, scope: EraserScope): string[] {
  const ref = scope.personRef.trim();
  if (record.churchScope === "rollChurch") return [ref, scope.churchId, scope.churchId];
  return [scope.churchId, ref];
}

/** The phrase an operator types before a delete is allowed. */
export function eraserConfirmationPhrase(record: ErasableRecord, scope: EraserScope): string {
  return `DELETE ${record.id} ${scope.personRef.trim()}`;
}

/** True only when the typed phrase matches, ignoring stray spaces and case. */
export function eraserConfirmed(typed: string, record: ErasableRecord, scope: EraserScope): boolean {
  return typed.trim().toUpperCase() === eraserConfirmationPhrase(record, scope).toUpperCase();
}

/**
 * Why a delete may not go ahead, or null when it may.
 *
 * The endpoint and the screen both call this, so a disabled button and a refused
 * request can never tell an operator two different stories.
 */
export function eraserRefusal(input: {
  recordId: string;
  scope: EraserScope;
  confirm: string;
  reason: string;
  platformRole: string;
}): string | null {
  if (!mayErasePlatformRecords(input.platformRole)) {
    return "Only the Platform Owner may delete records.";
  }
  const record = erasableRecord(input.recordId);
  if (!record) return "Choose what to delete.";
  if (!input.scope.churchId.trim()) return "Choose the church whose record this is.";
  if (!input.scope.personRef.trim()) return `Enter the ${record.person.label}.`;
  if (input.reason.trim().length < 3) return "Say why this data is being deleted.";
  if (!eraserConfirmed(input.confirm, record, input.scope)) {
    return `Type ${eraserConfirmationPhrase(record, input.scope)} to confirm.`;
  }
  return null;
}

/** The one-line summary written to both audit trails. */
export function eraserSummary(input: {
  record: ErasableRecord;
  removed: number;
  scope: EraserScope;
  churchName: string;
  reason: string;
}): string {
  const rows = input.removed.toLocaleString();
  return `Platform owner deleted ${rows} ${input.record.label.toLowerCase()} for ${input.record.person.label} ${input.scope.personRef.trim()} at ${input.churchName}. Reason: ${input.reason.trim()}`;
}
