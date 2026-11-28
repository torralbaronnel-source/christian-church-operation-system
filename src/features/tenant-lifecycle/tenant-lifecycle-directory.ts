import type { ChurchStatus } from "@/lib/church-directory";

// The tenant lifecycle rules, kept free of the database so the console, the API
// and the tests all read one copy.
//
// A church is not one row: it owns records in many tables plus files in the
// bucket. Everything below describes that bundle, in the order a purge must
// follow, so nothing is left floating and no foreign key blocks the delete.

export type TenantTableKey =
  /** Every row has its own `church_id`. */
  | "churchId"
  /** The row is keyed by `<churchId>:<personId>` in `id`. */
  | "profileId"
  /** The row names the church in either `church_id` or `to_church_id`. */
  | "churchOrTarget";

export type TenantTable = {
  table: string;
  key: TenantTableKey;
  /** The group the console shows this table under. */
  tier: TenantTier;
  /** What the rows are, in plain words. */
  label: string;
};

export type TenantTier = "identity" | "congregation" | "operations" | "finance" | "web";

export const tenantTierLabels: Record<TenantTier, string> = {
  identity: "Identity and access",
  congregation: "Congregation and pastoral care",
  operations: "Services and attendance",
  finance: "Finance",
  web: "Web, support and audit",
};

/**
 * Tables that deliberately hold no tenant rows.
 *
 * A purge must leave these alone, and the console says why, so an omission from
 * the bundle is a decision on the record rather than a forgotten table.
 */
export type SharedTable = { table: string; reason: string };

export const tenantSharedTables: SharedTable[] = [
  {
    table: "platform_settings",
    reason: "One platform-wide row every church shares, so a purge must never delete it.",
  },
  {
    table: "platform_users",
    reason: "Platform staff, who hold no tenant row by design.",
  },
  {
    table: "users",
    reason:
      "A legacy application-identity table keyed by org_id, not church_id. Nothing in the app reads or writes it, and a church has no route to it, so a purge must leave it alone.",
  },
  {
    table: "user_roles",
    reason:
      "Legacy role links that hang off users and ministries, never off a church. Nothing reads or writes it, so it is not part of a tenant.",
  },
  {
    table: "ministries",
    reason:
      "A legacy ministry list keyed by org_id. Real ministry names live on the member record and in the shared front-end catalog, so no church owns a row here.",
  },
  {
    table: "organizations",
    reason:
      "An older layer above churches that no church row links to. A church has no org_id, so there is nothing here to purge.",
  },
  {
    table: "church_portal_requests",
    reason:
      "An application from a church leader belongs to the platform, not to the church: a purge keeps the application and clears only its link to the tenant, so the record of how that church arrived survives the church itself.",
  },
];

/**
 * The purge order. Children before parents, sessions before people, and the
 * church row last — the reverse of how the records were created.
 */
export const tenantTables: TenantTable[] = [
  { table: "church_auth_sessions", key: "churchId", tier: "identity", label: "live sign-ins" },
  { table: "church_auth_throttle", key: "churchId", tier: "identity", label: "sign-in attempt counters" },
  { table: "password_reset_tokens", key: "churchId", tier: "identity", label: "password reset links" },
  { table: "support_ticket_messages", key: "churchId", tier: "web", label: "support replies" },
  { table: "support_tickets", key: "churchId", tier: "web", label: "support tickets" },
  { table: "church_landing_pages", key: "churchId", tier: "web", label: "landing pages" },
  // Prayer responses point at a request, so they go first.
  { table: "prayer_interactions", key: "churchId", tier: "congregation", label: "prayer responses" },
  { table: "prayer_requests", key: "churchId", tier: "congregation", label: "prayer requests" },
  { table: "event_checkins", key: "churchId", tier: "operations", label: "attendance records" },
  { table: "church_events", key: "churchId", tier: "operations", label: "events" },
  { table: "finance_transactions", key: "churchId", tier: "finance", label: "ledger entries" },
  { table: "member_giving_records", key: "churchId", tier: "finance", label: "member giving" },
  { table: "donations", key: "churchId", tier: "finance", label: "donations" },
  { table: "expenses", key: "churchId", tier: "finance", label: "expenses" },
  { table: "offering_batches", key: "churchId", tier: "finance", label: "offering batches" },
  { table: "budgets", key: "churchId", tier: "finance", label: "budgets" },
  { table: "finance_assignments", key: "churchId", tier: "finance", label: "custody assignments" },
  { table: "finance_accounts", key: "churchId", tier: "finance", label: "accounts" },
  { table: "funds", key: "churchId", tier: "finance", label: "funds" },
  { table: "member_milestones", key: "churchId", tier: "congregation", label: "milestones" },
  { table: "member_transfers", key: "churchOrTarget", tier: "congregation", label: "transfers" },
  { table: "member_number_counters", key: "churchId", tier: "congregation", label: "number counters" },
  { table: "church_members", key: "churchId", tier: "congregation", label: "members" },
  { table: "households", key: "churchId", tier: "congregation", label: "households" },
  { table: "user_permission_overrides", key: "churchId", tier: "identity", label: "permission overrides" },
  { table: "person_role_assignments", key: "churchId", tier: "identity", label: "role assignments" },
  { table: "module_heads", key: "churchId", tier: "identity", label: "module heads" },
  { table: "role_permissions", key: "churchId", tier: "identity", label: "role grants" },
  { table: "custom_permissions", key: "churchId", tier: "identity", label: "custom permissions" },
  { table: "roles", key: "churchId", tier: "identity", label: "roles" },
  { table: "account_profiles", key: "profileId", tier: "identity", label: "account profiles" },
  { table: "people", key: "churchId", tier: "identity", label: "staff and leaders" },
  { table: "church_admins", key: "churchId", tier: "identity", label: "administrators" },
  { table: "audit_logs", key: "churchId", tier: "web", label: "audit entries" },
];

/**
 * The WHERE clause a purge uses for one table, with `?` placeholders.
 *
 * The clause is a constant per table and the church id always travels as a
 * bound value, so no request can ever shape the SQL. The table name is *not*
 * bound - it is interpolated - so it is checked against `tenantTables` first:
 * every caller passes a row of that constant list, and anything else is a bug
 * worth failing loudly rather than a string worth trusting.
 */
export function tenantDeleteWhere(table: string, key: TenantTableKey): { clause: string; placeholders: number } {
  assertKnownTenantTable(table);
  if (key === "profileId") return { clause: `"${table}".id LIKE ?`, placeholders: 1 };
  if (key === "churchOrTarget") {
    return { clause: `("${table}".church_id = ? OR "${table}".to_church_id = ?)`, placeholders: 2 };
  }
  return { clause: `"${table}".church_id = ?`, placeholders: 1 };
}

/** Every table a purge may name, so an interpolated identifier stays ours. */
const knownTenantTables = new Set(tenantTables.map((entry) => entry.table));

/**
 * Refuse a table name that is not one of this codebase's own.
 *
 * The name goes into SQL as an identifier, which cannot be a bound parameter.
 * The list is the guarantee: a name outside it never reaches the statement,
 * so a future caller cannot turn this helper into an injection point.
 */
function assertKnownTenantTable(table: string): void {
  if (!knownTenantTables.has(table)) throw new Error(`Unknown tenant table: ${table}`);
}

/**
 * The values a purge binds for one table's WHERE clause.
 *
 * The profile key is a prefix followed by `:personId`, so the wildcard has to
 * travel with the bound value. It is built here, in one place, because a bare
 * church id matches no profile at all: that is how a purged church's own
 * administrator profile once survived its own purge, leaving an avatar pointing
 * into a bucket folder that no longer existed.
 */
export function tenantDeleteArgs(key: TenantTableKey, churchId: string): string[] {
  if (key === "profileId") return [`${churchId}:%`];
  if (key === "churchOrTarget") return [churchId, churchId];
  return [churchId];
}

/**
 * Rows that name a church in text instead of naming it by church id.
 *
 * These sit outside the purge list on purpose. `audit_logs` is the platform's
 * record of what happened and must outlive the church it describes, and
 * `platform_settings` is one row every church shares, so neither may be deleted.
 * What is left is genuine residue a row-keyed delete walks straight past: an
 * avatar filed under the church's own folder whose profile id does not start
 * with the church id, and a sign-in lockout counter keyed by the church's
 * address rather than by its id.
 *
 * Every clause is pinned to the church being purged. A loose word match would
 * reach the founder's own account profile, whose email names the church, so the
 * patterns are the slug's storage folder and the slug keyed counter only.
 */
export function tenantRemnantWhere(
  churchId: string,
  slug: string,
): { table: string; clause: string; args: string[] }[] {
  void churchId;
  return [
    {
      table: "account_profiles",
      clause: `"account_profiles".avatar_url LIKE ?`,
      args: [`%/COSS profile picture/${slug}/%`],
    },
    {
      // The bucket writes the folder name with its space encoded, so both
      // spellings are matched rather than guessing which one was stored.
      table: "account_profiles",
      clause: `"account_profiles".avatar_url LIKE ?`,
      args: [`%/COSS%20profile%20picture/${slug}/%`],
    },
    {
      table: "church_auth_throttle",
      clause: `"church_auth_throttle".church_id = ?`,
      args: [slug],
    },
  ];
}

/** The folders a tenant's files live in. Empty folders simply return nothing. */
export function tenantStoragePrefixes(churchId: string, slug: string): string[] {
  return [
    `branding/${churchId}/`,
    `logo/${churchId}/`,
    `COSS profile picture/${slug}/`,
    `receipts/${churchId}/`,
    `attachments/${churchId}/`,
    `certificates/${churchId}/`,
  ];
}

/** The phrase an operator must type before a permanent purge is allowed. */
export function purgeConfirmationPhrase(slug: string): string {
  return `DELETE ${slug}`;
}

/** True only when the typed phrase matches the church's own address exactly. */
export function purgeConfirmed(typed: string, slug: string): boolean {
  return typed.trim() === purgeConfirmationPhrase(slug);
}

/** A byte count a person can read. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[unit]}`;
}

export type TenantLifecycleAction = "suspend" | "archive" | "reactivate" | "purge";

export type TenantLifecycleResult = {
  ok: boolean;
  status?: ChurchStatus | "purged";
  message: string;
  warning?: string;
};

/**
 * Whether an action is allowed from the current status, and the message that
 * explains a refusal. Kept here so the endpoint and the console agree.
 */
export function lifecycleRefusal(status: ChurchStatus, action: TenantLifecycleAction): string | null {
  if (action === "purge") return null; // always offered: a delete is decided by the typed phrase
  if (action === "suspend" && status !== "active") {
    return "Only an active church can be suspended.";
  }
  if (action === "archive" && status === "archived") {
    return "This church is already archived.";
  }
  if (action === "reactivate" && status === "active") {
    return "This church is already active.";
  }
  return null;
}

/** The one-line summary written to the platform audit log for each action. */
export function lifecycleSummary(
  action: TenantLifecycleAction,
  name: string,
  slug: string,
  extra?: { rows?: number; files?: number; bytes?: number },
): string {
  if (action === "suspend") return `Suspended church ${name} (${slug}); every sign-in was revoked. No records were deleted.`;
  if (action === "archive") return `Archived church ${name} (${slug}); it is read-only until reactivated.`;
  if (action === "reactivate") return `Reactivated church ${name} (${slug}).`;
  const rows = extra?.rows ?? 0;
  const files = extra?.files ?? 0;
  const bytes = formatBytes(extra?.bytes ?? 0);
  return `Deep-purged church ${name} (${slug}). Removed ${rows.toLocaleString()} database rows and ${files} files (${bytes}). This cannot be undone.`;
}
