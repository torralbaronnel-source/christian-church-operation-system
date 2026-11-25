import { eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churches } from "@/lib/schema";
import { listObjects } from "@/lib/storage.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  formatBytes,
  lifecycleRefusal,
  lifecycleSummary,
  purgeConfirmed,
  tenantStoragePrefixes,
  tenantTables,
  type TenantLifecycleAction,
  type TenantTableKey,
} from "./tenant-lifecycle-directory";

// Server-side tenant lifecycle work: the footprint read and the three status
// changes. Every function takes the church id explicitly and never trusts a
// browser-supplied slug.

/**
 * The SQL that selects one church's rows for a table.
 *
 * Table and column names come from `tenantTables` (a constant list in this
 * codebase), never from a request; the church id always travels as a bound
 * parameter.
 */
function tenantWhere(table: string, key: TenantTableKey, churchId: string): SQL {
  if (key === "profileId") {
    return sql`${sql.raw(`"${table}"`)}.id LIKE ${`${churchId}:%`}`;
  }
  if (key === "churchOrTarget") {
    return sql`(${sql.raw(`"${table}"`)}.church_id = ${churchId} OR ${sql.raw(`"${table}"`)}.to_church_id = ${churchId})`;
  }
  return sql`${sql.raw(`"${table}"`)}.church_id = ${churchId}`;
}

/** Rows owned by one church in one table, counted in place. */
async function countOne(table: string, key: TenantTableKey, churchId: string): Promise<number> {
  const db = await getDb();
  const statement = sql`SELECT count(*) AS n FROM ${sql.raw(`"${table}"`)} WHERE ${tenantWhere(table, key, churchId)}`;
  const rows = await db.all<{ n: number | bigint }>(statement);
  return Number(rows[0]?.n ?? 0);
}

export type TenantFootprintRow = { table: string; label: string; tier: string; count: number };

export type TenantManifest = {
  church: { id: string; name: string; slug: string; status: string; customDomain: string | null };
  database: {
    rows: TenantFootprintRow[];
    totalRecords: number;
    members: number;
    events: number;
    checkins: number;
    financeRecords: number;
    staffAccounts: number;
    activeSessions: number;
  };
  storage: { fileCount: number; totalBytes: number; formattedSize: string; available: boolean; note?: string };
};

/** A count for every table the bundle names, in the document's order. */
export async function tenantCounts(churchId: string): Promise<TenantFootprintRow[]> {
  const rows: TenantFootprintRow[] = [];
  for (const entry of tenantTables) {
    rows.push({
      table: entry.table,
      label: entry.label,
      tier: entry.tier,
      count: await countOne(entry.table, entry.key, churchId),
    });
  }
  return rows;
}

/** Everything one church owns, counted — read before any lifecycle action. */
export async function tenantManifest(churchId: string): Promise<TenantManifest> {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) throw new Error("Church not found. Refresh the list and try again.");

  const rows = await tenantCounts(churchId);
  const totalRecords = rows.reduce((sum, row) => sum + row.count, 0);
  const countOf = (table: string) => rows.find((row) => row.table === table)?.count ?? 0;

  let fileCount = 0;
  let totalBytes = 0;
  let available = true;
  let note: string | undefined;
  try {
    for (const prefix of tenantStoragePrefixes(churchId, church.slug)) {
      const objects = await listObjects(prefix);
      fileCount += objects.length;
      totalBytes += objects.reduce((sum, object) => sum + object.size, 0);
    }
  } catch (error) {
    // A storage problem must never hide the database footprint.
    available = false;
    note = error instanceof Error ? error.message : "The bucket could not be read.";
  }

  return {
    church: {
      id: church.id,
      name: church.name,
      slug: church.slug,
      status: church.status,
      customDomain: church.customDomain ?? null,
    },
    database: {
      rows,
      totalRecords,
      members: countOf("church_members"),
      events: countOf("church_events"),
      checkins: countOf("event_checkins"),
      financeRecords:
        countOf("finance_transactions") +
        countOf("donations") +
        countOf("expenses") +
        countOf("offering_batches") +
        countOf("member_giving_records"),
      staffAccounts: countOf("people"),
      activeSessions: countOf("church_auth_sessions"),
    },
    storage: {
      fileCount,
      totalBytes,
      formattedSize: formatBytes(totalBytes),
      available,
      ...(note ? { note } : {}),
    },
  };
}

export type TenantStatusResult = {
  ok: true;
  status: string;
  revokedSessions: number;
  message: string;
  manifest: TenantManifest;
};

/**
 * Move a church between active, suspended and archived.
 *
 * Suspending keeps every record: only the live sign-ins are removed, so the
 * church cannot be used and cannot be re-entered with an old browser session,
 * while a single reactivation brings everything back exactly as it was.
 */
export async function setTenantStatus(
  churchId: string,
  action: Extract<TenantLifecycleAction, "suspend" | "archive" | "reactivate">,
  actor: string,
): Promise<TenantStatusResult> {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) throw new Error("Church not found. Refresh the list and try again.");

  const refusal = lifecycleRefusal(church.status as never, action);
  if (refusal) throw new Error(refusal);

  const nextStatus = action === "suspend" ? "suspended" : action === "archive" ? "archived" : "active";
  await db.update(churches).set({ status: nextStatus }).where(eq(churches.id, churchId));

  // A shut church must not stay reachable through a cookie issued earlier.
  let revokedSessions = 0;
  if (action !== "reactivate") {
    const removed = await db
      .delete(churchAuthSessions)
      .where(eq(churchAuthSessions.churchId, churchId))
      .returning({ id: churchAuthSessions.id });
    revokedSessions = removed.length;
  }

  const summary = lifecycleSummary(action, church.name, church.slug);
  await writeAudit({
    actor,
    action: "update",
    entity: "church_tenant_bundle",
    entityId: churchId,
    churchId,
    summary: revokedSessions
      ? `${summary} Revoked ${revokedSessions} active sign-in${revokedSessions === 1 ? "" : "s"}.`
      : summary,
  }).catch(() => undefined);

  return {
    ok: true,
    status: nextStatus,
    revokedSessions,
    message: revokedSessions
      ? `${summary} Revoked ${revokedSessions} active sign-in${revokedSessions === 1 ? "" : "s"}.`
      : summary,
    manifest: await tenantManifest(churchId),
  };
}

export type TenantPurgeResult = {
  ok: true;
  message: string;
  removed: { rows: number; files: number; bytes: number; formattedSize: string };
  /** Rows and files still found afterwards. Empty means a true zero-residue purge. */
  leftovers: { table: string; count: number }[];
  leftoverFiles: string[];
};

/** Remove every file the tenant owns, returning what was deleted and what was not. */
async function purgeTenantStorage(
  churchId: string,
  slug: string,
): Promise<{ files: number; bytes: number; failures: string[] }> {
  const { deleteObject } = await import("@/lib/storage.server");
  let files = 0;
  let bytes = 0;
  const failures: string[] = [];
  for (const prefix of tenantStoragePrefixes(churchId, slug)) {
    let objects: { key: string; size: number }[] = [];
    try {
      objects = await listObjects(prefix);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : "A folder could not be listed.");
      continue;
    }
    for (const object of objects) {
      try {
        await deleteObject(object.key);
        files += 1;
        bytes += object.size;
      } catch {
        failures.push(object.key);
      }
    }
  }
  return { files, bytes, failures };
}

/**
 * Delete a church and everything it owns: rows, files, and the tenant row itself.
 *
 * The deletion runs in one database transaction so a half-deleted tenant can
 * never exist, and the bucket is cleaned straight afterwards. Afterwards the
 * same counts are read again: anything still found is reported instead of being
 * waved away, because "almost deleted" is a data leak.
 */
export async function purgeTenant(
  churchId: string,
  input: { actor: string; confirmSlug: string; reason: string },
): Promise<TenantPurgeResult> {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) throw new Error("Church not found. Refresh the list and try again.");
  if (!purgeConfirmed(input.confirmSlug, church.slug)) {
    throw new Error(`Type DELETE ${church.slug} exactly to confirm, so the wrong church is never purged.`);
  }

  const before = await tenantCounts(churchId);
  const removedRows = before.reduce((sum, row) => sum + row.count, 0);

  // Children first, then the tenant row: the reverse of how they were created.
  await db.transaction(async (tx) => {
    for (const entry of tenantTables) {
      await tx.run(sql`DELETE FROM ${sql.raw(`"${entry.table}"`)} WHERE ${tenantWhere(entry.table, entry.key, churchId)}`);
    }
    await tx.run(sql`DELETE FROM ${sql.raw('"churches"')} WHERE id = ${churchId}`);
  });

  const storage = await purgeTenantStorage(churchId, church.slug);

  const after = await tenantCounts(churchId);
  const leftovers = after.filter((row) => row.count > 0).map((row) => ({ table: row.table, count: row.count }));

  const message = lifecycleSummary("purge", church.name, church.slug, {
    rows: removedRows,
    files: storage.files,
    bytes: storage.bytes,
  });

  // The tenant row is gone, so the record of the purge belongs to the platform
  // log itself: it must survive the tenant it describes.
  await writeAudit({
    actor: input.actor,
    action: "delete",
    entity: "church_tenant_bundle",
    entityId: churchId,
    summary: `${message} Reason: ${input.reason}`,
  }).catch(() => undefined);

  return {
    ok: true,
    message,
    removed: {
      rows: removedRows,
      files: storage.files,
      bytes: storage.bytes,
      formattedSize: formatBytes(storage.bytes),
    },
    leftovers,
    leftoverFiles: storage.failures,
  };
}
