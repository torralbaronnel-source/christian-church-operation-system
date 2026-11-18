// Pure types and helpers for the console audit trail.
//
// The log is append-only: one row per change, holding the before and after
// snapshot so a review can see exactly what changed. No React, no database.

export const auditActions = ["create", "update", "delete"] as const;
export type AuditAction = (typeof auditActions)[number];

export type AuditSnapshot = Record<string, string | null>;

export type AuditEntry = {
  id: string;
  actor: string;
  action: AuditAction;
  entity: string; // people
  entityId: string;
  churchId?: string | undefined;
  summary: string;
  before?: AuditSnapshot | undefined;
  after?: AuditSnapshot | undefined;
  createdAt: string;
};

export function formatAuditId(): string {
  const stamp = Date.now().toString(36);
  const noise = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, "0");
  return `aud_${stamp}_${noise}`;
}

export const actionTone: Record<AuditAction, string> = {
  create: "border-emerald-200 bg-emerald-50 text-emerald-700",
  update: "border-sky-200 bg-sky-50 text-sky-700",
  delete: "border-rose-200 bg-rose-50 text-rose-700",
};

/** A plain, human sentence: "Henrico Reyes — changed title, status". */
export function describeChange(
  before: AuditSnapshot | undefined,
  after: AuditSnapshot | undefined,
): string[] {
  if (!before && after) return ["created"];
  if (before && !after) return ["deleted"];
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    const from = JSON.stringify(before[key] ?? null);
    const to = JSON.stringify(after[key] ?? null);
    if (from !== to) changed.push(key.replace(/([A-Z])/g, " $1").toLowerCase());
  }
  return changed;
}

export const auditEntityLabels: Record<string, string> = {
  people: "People",
};

export function auditFilters(entries: AuditEntry[], query: string, action: string): AuditEntry[] {
  const needle = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (action !== "all" && entry.action !== action) return false;
    if (!needle) return true;
    return `${entry.summary} ${entry.actor} ${entry.entityId} ${entry.action}`
      .toLowerCase()
      .includes(needle);
  });
}
