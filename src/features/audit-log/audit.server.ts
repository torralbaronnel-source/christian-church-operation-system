import { and, desc, eq } from "drizzle-orm";
import { getActivityDb } from "@/lib/db.server";
import { getCookie } from "@tanstack/react-start/server";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { auditLogs } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import {
  formatAuditId,
  type AuditAction,
  type AuditEntry,
  type AuditSnapshot,
} from "./audit-directory";

// Server-only database work for the console audit trail.
// Append-only: rows are written by the other modules and read by the UI.
// Never import this from a route/component file.

type LogRow = typeof auditLogs.$inferSelect;

function parse(value: string | null): AuditSnapshot | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return undefined;
    const out: AuditSnapshot = {};
    for (const [key, raw] of Object.entries(parsed as Record<string, unknown>)) {
      out[key] = raw === null || raw === undefined ? null : String(raw);
    }
    return out;
  } catch {
    return undefined;
  }
}

function toEntry(row: LogRow): AuditEntry {
  return {
    id: row.id,
    actor: row.actor,
    action: row.action as AuditAction,
    entity: row.entity,
    entityId: row.entityId,
    churchId: row.churchId ?? undefined,
    summary: row.summary,
    before: parse(row.beforeJson),
    after: parse(row.afterJson),
    createdAt: row.createdAt,
  };
}

/**
 * Changes logged in the console, newest first. Every entry is tenant-tagged.
 *
 * Pass a church id to see that tenant's trail. Passing none is the platform
 * owner's view across every church — the console is platform level, so this is
 * the whole platform trail, not a silently empty list. A named church that does
 * not exist is an error: showing another tenant's trail would be worse than an
 * error message.
 */
export async function listAuditEntries(limit = 300, churchId?: string | null): Promise<AuditEntry[]> {
  const named = churchId?.trim();
  if (named) {
    const { church, notFound } = await resolveTenant(named);
    if (notFound) throw new Error(otherChurchMessage);
    if (!church) throw new Error(missingChurchMessage);
    const db = await getActivityDb();
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.churchId, church.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    return rows.map(toEntry);
  }

  // No church named: the platform-wide trail. Only an empty database is empty.
  const { church, ambiguous } = await resolveTenant(named);
  if (!ambiguous && !church) return [];
  const db = await getActivityDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
  return rows.map(toEntry);
}

export type AuditWrite = {
  actor?: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  churchId?: string | undefined;
  summary: string;
  before?: AuditSnapshot | undefined;
  after?: AuditSnapshot | undefined;
};

/**
 * Append one change to the log. A failure here must never lose the saved
 * record, so the caller treats logging as best-effort.
 */
export async function writeAudit(write: AuditWrite): Promise<void> {
  let staff = null;
  try { staff = await getDevStaff(getCookie(devCookieName)); } catch { /* Outside request context. */ }
  // The audit trail lives on the activity store: it is evidence, never authority.
  const db = await getActivityDb();
  await db.insert(auditLogs).values({
    id: formatAuditId(),
    actor: write.actor ?? (staff ? `${staff.fullName} (${staff.id})` : "system"),
    action: write.action,
    entity: write.entity,
    entityId: write.entityId,
    churchId: write.churchId ?? null,
    summary: write.summary,
    beforeJson: write.before ? JSON.stringify(write.before) : null,
    afterJson: write.after ? JSON.stringify(write.after) : null,
  });
}
