import { eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { getTurso } from "@/lib/turso.server";
import { churchAuthSessions, churches } from "@/lib/schema";
import { listObjects } from "@/lib/storage.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  formatBytes,
  lifecycleRefusal,
  lifecycleSummary,
  purgeConfirmed,
  tenantDeleteArgs,
  tenantDeleteWhere,
  tenantRemnantWhere,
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
async function countOne(
  table: string,
  key: TenantTableKey,
  churchId: string,
): Promise<{ count: number; failed: boolean }> {
  const db = await getDb();
  const statement = sql`SELECT count(*) AS n FROM ${sql.raw(`"${table}"`)} WHERE ${tenantWhere(table, key, churchId)}`;
  try {
    const rows = await db.all<{ n: number | bigint }>(statement);
    return { count: Number(rows[0]?.n ?? 0), failed: false };
  } catch {
    // A table that cannot be counted must not blank the whole footprint: the
    // row is marked uncounted so the console shows a dash and the total skips it.
    return { count: 0, failed: true };
  }
}

/**
 * The text columns of `platform_settings`, scanned for a church reference.
 *
 * `platform_settings` is one row every church shares, so no tenant owns it and a
 * purge must never delete it. The scan is what makes that a checked fact instead
 * of an assumption: if a future change ever stores a church address there, the
 * purge reports the row rather than leaving a silent trace behind.
 */
const platformSettingsTextColumns = [
  "id",
  "platform_name",
  "tagline",
  "company_name",
  "support_email",
  "public_url",
  "logo_light_url",
  "logo_dark_url",
  "logo_icon_url",
  "favicon_url",
  "og_image_url",
  "watermark_policy",
  "watermark_custom_text",
  "watermark_link_url",
  "admin_console_theme",
  "admin_density",
] as const;

export type PlatformSettingsReport = {
  /** How many shared rows exist. One today, and a purge must not change it. */
  rows: number;
  /** Shared rows that name this church, which would be residue worth clearing. */
  references: number;
  /**
   * True when the shared row could not be read at all.
   *
   * The purge prompts this check before and after the delete. A read that fails
   * must never abort a purge: the delete is the operator's decision, and a
   * settings row that could not be counted is a gap in the receipt, not a reason
   * to leave a church half-deleted with no audit trail.
   */
  unavailable?: boolean;
};

export async function platformSettingsReport(churchId: string, slug: string): Promise<PlatformSettingsReport> {
  const db = await getDb();
  const haystack = sql.raw(platformSettingsTextColumns.map((column) => `coalesce("${column}", '')`).join(" || ' ' || "));
  try {
    const rows = await db.all<{ n: number | bigint }>(sql`SELECT count(*) AS n FROM "platform_settings"`);
    const hits = await db.all<{ n: number | bigint }>(
      sql`SELECT count(*) AS n FROM "platform_settings" WHERE instr(lower(${haystack}), lower(${churchId})) > 0 OR instr(lower(${haystack}), lower(${slug})) > 0`,
    );
    return { rows: Number(rows[0]?.n ?? 0), references: Number(hits[0]?.n ?? 0) };
  } catch {
    // The connection dropped mid-purge once, and this read took the whole
    // operation down with it. Reported as unavailable so the console says the
    // shared row could not be checked instead of claiming a clean sweep.
    return { rows: 0, references: 0, unavailable: true };
  }
}

export type TenantFootprintRow = {
  table: string;
  label: string;
  tier: string;
  count: number;
  /** True when the table could not be counted, so the console never shows a false zero. */
  uncounted?: boolean;
};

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
  /** The platform-wide row this church shares, and whether it names the church. */
  platform: PlatformSettingsReport;
};

/** A count for every table the bundle names, in the document's order. */
export async function tenantCounts(churchId: string): Promise<TenantFootprintRow[]> {
  const rows: TenantFootprintRow[] = [];
  for (const entry of tenantTables) {
    const { count, failed } = await countOne(entry.table, entry.key, churchId);
    rows.push({
      table: entry.table,
      label: entry.label,
      tier: entry.tier,
      count,
      ...(failed ? { uncounted: true } : {}),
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
  const totalRecords = rows.reduce((sum, row) => sum + (row.uncounted ? 0 : row.count), 0);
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
    platform: await platformSettingsReport(churchId, church.slug),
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
  leftovers: { table: string; count: number; uncounted?: boolean }[];
  leftoverFiles: string[];
  /** False only if a purge wrongly changed the platform's own shared row. */
  sharedIntact: boolean;
  /** What the shared platform settings looked like after the purge. */
  platform: PlatformSettingsReport;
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
  const removedRows = before.reduce((sum, row) => sum + (row.uncounted ? 0 : row.count), 0);
  const platformBefore = await platformSettingsReport(churchId, church.slug);

  // One request, one transaction. The Turso HTTP transport stitches a long
  // interactive transaction together out of many round trips, and a single
  // dropped one leaves the delete half done with an error naming whatever
  // statement happened to be in flight. A batch is sent whole, so it either
  // lands completely or not at all.
  const statements: { sql: string; args: string[] }[] = [
    // A portal request is the platform's record of the application, not the
    // church's own row, so it stays and only its tenant link is cleared — that
    // link is a hard foreign key and must not block the purge.
    {
      sql: 'UPDATE "church_portal_requests" SET provisioned_church_id = NULL WHERE provisioned_church_id = ?',
      args: [churchId],
    },
  ];
  // Children first, then the tenant row: the reverse of how they were created.
  for (const entry of tenantTables) {
    const { clause } = tenantDeleteWhere(entry.table, entry.key);
    statements.push({
      sql: `DELETE FROM "${entry.table}" WHERE ${clause}`,
      args: tenantDeleteArgs(entry.key, churchId),
    });
  }
  // Then the rows that name the church in text rather than by church id, which
  // a row-keyed delete walks straight past. Each clause is pinned to this
  // church's own storage folder and address, never a loose word match.
  for (const remnant of tenantRemnantWhere(churchId, church.slug)) {
    statements.push({ sql: `DELETE FROM "${remnant.table}" WHERE ${remnant.clause}`, args: remnant.args });
  }
  statements.push({ sql: 'DELETE FROM "churches" WHERE id = ?', args: [churchId] });

  try {
    await getTurso().batch(statements, "write");
  } catch (error) {
    // The reason is reported as it stands: a purge that did not happen must say
    // why, instead of leaving an operator guessing whether data went missing.
    const reason = error instanceof Error ? error.message : "The database refused the delete.";
    throw new Error(`The purge stopped and nothing was deleted. ${reason}`);
  }

  const storage = await purgeTenantStorage(churchId, church.slug);

  const after = await tenantCounts(churchId);
  const leftovers = after
    .filter((row) => row.count > 0 || row.uncounted)
    .map((row) => ({ table: row.table, count: row.count, ...(row.uncounted ? { uncounted: true } : {}) }));

  // The shared platform row is checked last: a reference to the church that was
  // left there is residue, and a changed row count means a purge reached into
  // platform-wide data it must never touch. Both are reported, never smoothed over.
  const platform = await platformSettingsReport(churchId, church.slug);
  const sharedIntact = platform.unavailable || platformBefore.unavailable ? true : platform.rows === platformBefore.rows;
  if (platform.references > 0) {
    leftovers.push({ table: "platform_settings (shared)", count: platform.references });
  }
  if (platform.unavailable) {
    // Said plainly, so a receipt never reads cleaner than the check that made it.
    leftovers.push({ table: "platform_settings (shared)", count: 0, uncounted: true });
  }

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
    sharedIntact,
    platform,
  };
}
