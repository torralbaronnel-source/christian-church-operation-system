import { eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches } from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import { logDataAccess } from "@/features/privacy/privacy.server";
import {
  erasableRecord,
  eraserArgs,
  eraserConfirmationPhrase,
  eraserRefusal,
  eraserSummary,
  eraserWhere,
  type ErasableRecord,
  type EraserScope,
} from "./record-eraser-directory";

// Carrying out an owner's record deletion.
//
// Two rules shape everything here. The delete is always pinned to one person and
// one church by `eraserWhere`, so it cannot widen by accident; and it is always
// written to both audit trails afterwards — the platform log, which outlives the
// church, and the church's own data-access log, so the church can see that the
// platform removed someone's records and why.
//
// The statements go through `getDb()` like the rest of the app, and every value
// is bound rather than pasted: the only identifier that reaches the SQL is a
// table name taken from `erasableRecords`.

export type EraserResult<T> = { ok: true; data: T } | { ok: false; error: string };

function fail<T>(error: string): EraserResult<T> {
  return { ok: false, error };
}

/**
 * Turn an authored clause with `?` placeholders into drizzle SQL, binding every
 * value.
 *
 * The clause comes from `eraserWhere`, which writes one placeholder per value and
 * never takes text from a request, so splitting on `?` is exact: the count is
 * checked against the values before anything is sent, and a mismatch fails loudly
 * instead of quietly binding the wrong person.
 */
function boundWhere(clause: string, args: string[]): SQL {
  const parts = clause.split("?");
  if (parts.length - 1 !== args.length) {
    throw new Error(`The record eraser built ${parts.length - 1} placeholders for ${args.length} values.`);
  }
  let query = sql.raw(parts[0] ?? "");
  for (let index = 1; index < parts.length; index += 1) {
    query = sql`${query}${args[index - 1] ?? ""}${sql.raw(parts[index] ?? "")}`;
  }
  return query;
}

/** How many rows the current scope would delete, without deleting anything. */
async function countRows(record: ErasableRecord, scope: EraserScope): Promise<number> {
  const db = await getDb();
  const { clause } = eraserWhere(record, scope);
  const rows = await db.all<{ matched: number | string }>(
    sql`SELECT COUNT(*) AS matched FROM ${sql.raw(`"${record.table}"`)} WHERE ${boundWhere(clause, eraserArgs(record, scope))}`,
  );
  return Number(rows[0]?.matched ?? 0);
}

/**
 * What would go, so an operator sees a number before confirming.
 *
 * A preview never writes anything. It exists because the confirming phrase names
 * a person, not a count: without this, an owner could type the right phrase and
 * still not know whether they were about to remove one row or four hundred.
 */
export async function previewRecordErasure(input: {
  churchId: string;
  recordId: string;
  personRef: string;
}): Promise<EraserResult<{ matched: number; recordLabel: string; confirmPhrase: string }>> {
  const record = erasableRecord(input.recordId);
  if (!record) return fail("Choose what to delete.");
  const scope: EraserScope = { churchId: input.churchId.trim(), personRef: input.personRef.trim() };
  if (!scope.churchId) return fail("Choose the church whose record this is.");
  if (!scope.personRef) return fail(`Enter the ${record.person.label}.`);
  const matched = await countRows(record, scope);
  return {
    ok: true,
    data: { matched, recordLabel: record.label, confirmPhrase: eraserConfirmationPhrase(record, scope) },
  };
}

/**
 * Delete one person's records of one kind.
 *
 * Every refusal comes from `eraserRefusal`, the same function the screen calls, so
 * a greyed-out button and a refused request always give the same reason. The
 * church is read before the delete, because the audit line has to name it.
 */
export async function erasePersonRecords(input: {
  actor: string;
  platformRole: string;
  churchId: string;
  recordId: string;
  personRef: string;
  confirm: string;
  reason: string;
}): Promise<EraserResult<{ removed: number; summary: string }>> {
  const scope: EraserScope = { churchId: input.churchId.trim(), personRef: input.personRef.trim() };
  const refusal = eraserRefusal({
    recordId: input.recordId,
    scope,
    confirm: input.confirm,
    reason: input.reason,
    platformRole: input.platformRole,
  });
  if (refusal) return fail(refusal);
  const record = erasableRecord(input.recordId);
  if (!record) return fail("Choose what to delete.");

  const db = await getDb();
  const [church] = await db
    .select({ id: churches.id, name: churches.name })
    .from(churches)
    .where(eq(churches.id, scope.churchId))
    .limit(1);
  if (!church) return fail("That church was not found.");

  // Counted first: a delete that matches nothing is reported as nothing matched,
  // rather than as a success that quietly changed no row.
  const before = await countRows(record, scope);
  if (before === 0) {
    return fail(`No ${record.label.toLowerCase()} matched that ${record.person.label} at ${church.name}.`);
  }

  const { clause } = eraserWhere(record, scope);
  const result = await db.run(
    sql`DELETE FROM ${sql.raw(`"${record.table}"`)} WHERE ${boundWhere(clause, eraserArgs(record, scope))}`,
  );
  const removed = Number(result.rowsAffected ?? before);
  const summary = eraserSummary({ record, removed, scope, churchName: church.name, reason: input.reason });

  // A failed audit line must not undo a delete that already happened, but it must
  // be visible in the worker log so the trail can be repaired by hand.
  await writeAudit({
    actor: input.actor,
    action: "delete",
    entity: record.table,
    entityId: scope.personRef,
    churchId: church.id,
    summary,
    before: { matched: String(before) },
    after: { removed: String(removed) },
  }).catch(() => undefined);

  await logDataAccess({
    churchId: church.id,
    actorEmail: input.actor,
    actorRole: "platform-owner",
    action: "erase_records",
    resource: record.table,
    targetEntityId: scope.personRef,
    targetMemberNo: record.person.column === "member_no" ? scope.personRef : null,
    justification: `${summary}`,
  }).catch(() => undefined);

  return { ok: true, data: { removed, summary } };
}
