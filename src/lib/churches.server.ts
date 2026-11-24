import { asc, eq } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchAdmins, churches } from "./schema";
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  churchStatuses,
  formatAdminId,
  formatChurchId,
  normalizeSlug,
  parseServiceTimes,
  type ChurchAdminRecord,
  type ChurchRecord,
  type ChurchStatus,
  type ServiceTime,
} from "./church-directory";
import { createWorkosOrganization, inviteAdmin } from "./workos.server";
import { saveChurchDomain } from "./church-domains.server";
import { provisionDefaultRoles } from "@/features/permissions/default-roles.server";

// Server-only database work for the platform `/dev` portal.
// The `churches` table is the single source of truth: the page reads rows from
// here and writes changes back through the server functions in
// churches.functions.ts. Never import this from a route/component file.

type ChurchRow = typeof churches.$inferSelect;
type AdminRow = typeof churchAdmins.$inferSelect;

export type FirstAdminInput = {
  fullName: string;
  email: string;
  title: string;
};

export type NewChurchInput = {
  name: string;
  slug: string;
  legalName?: string | undefined;
  country?: string | undefined;
  enabledModules: string[];
  admin?: FirstAdminInput | undefined;
};

export type ChurchChange = {
  name?: string | undefined;
  customDomain?: string | null | undefined;
  faviconUrl?: string | null | undefined;
  logoUrl?: string | null | undefined;
  primaryColor?: string | undefined;
  accentColor?: string | undefined;
  enabledModules?: string[] | undefined;
  welcomeMessage?: string | null | undefined;
  serviceTimes?: ServiceTime[] | undefined;
  campusAddress?: string | null | undefined;
  contactPhone?: string | null | undefined;
  givingUrl?: string | null | undefined;
  status?: ChurchStatus | undefined;
};

export type ChurchResult =
  | { ok: true; church: ChurchRecord; warning?: string }
  | { ok: false; error: string };

function parseModules(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

function toAdminRecord(row: AdminRow): ChurchAdminRecord {
  return {
    id: row.id,
    churchId: row.churchId,
    email: row.email,
    fullName: row.fullName ?? undefined,
    title: row.title ?? undefined,
    roleSlug: row.roleSlug,
    status: row.status,
    workosUserId: row.workosUserId ?? undefined,
    workosInvitationId: row.workosInvitationId ?? undefined,
  };
}

function toRecord(row: ChurchRow, admins: ChurchAdminRecord[]): ChurchRecord {
  const first = admins[0];
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    legalName: row.legalName ?? undefined,
    country: row.country ?? undefined,
    customDomain: row.customDomain ?? undefined,
    domainProvider: row.domainProvider ?? undefined,
    hostnameId: row.hostnameId ?? undefined,
    dnsStatus: row.dnsStatus,
    sslStatus: row.sslStatus,
    domainVerifiedAt: row.domainVerifiedAt ?? undefined,
    welcomeMessage: row.welcomeMessage ?? undefined,
    serviceTimes: parseServiceTimes(row.serviceTimes),
    campusAddress: row.campusAddress ?? undefined,
    contactPhone: row.contactPhone ?? undefined,
    givingUrl: row.givingUrl ?? undefined,
    faviconUrl: row.faviconUrl ?? undefined,
    logoUrl: row.logoUrl ?? undefined,
    primaryColor: row.primaryColor,
    accentColor: row.accentColor,
    enabledModules: parseModules(row.enabledModules),
    status: (churchStatuses as string[]).includes(row.status)
      ? (row.status as ChurchStatus)
      : "active",
    // Member counts still come from the people tables (a known gap). Admin
    // counts come from the church_admins rows provisioned from `/dev`.
    members: 0,
    admins: admins.length,
    adminName: first?.fullName,
    adminEmail: first?.email,
    adminTitle: first?.title,
    adminInvites: admins,
  };
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE") && message.includes("slug")) return "That slug is already used.";
  if (message.includes("UNIQUE") && message.includes("custom_domain")) {
    return "That domain is already attached to another church.";
  }
  return "Could not save to the database. Try again.";
}

/** Church row + admins → the record the console and the UI use. */
export function toChurchRecord(row: ChurchRow, admins: ChurchAdminRecord[]): ChurchRecord {
  return toRecord(row, admins);
}

/** Every church in the platform with its provisioned admins, oldest first. */
export async function listChurches(): Promise<ChurchRecord[]> {
  const db = await getDb();
  const rows = await db.select().from(churches).orderBy(asc(churches.createdAt));
  const adminRows = await db.select().from(churchAdmins).orderBy(asc(churchAdmins.createdAt));
  const byChurch = new Map<string, ChurchAdminRecord[]>();
  for (const admin of adminRows.map(toAdminRecord)) {
    const list = byChurch.get(admin.churchId) ?? [];
    list.push(admin);
    byChurch.set(admin.churchId, list);
  }
  return rows.map((row) => toRecord(row, byChurch.get(row.id) ?? []));
}

/** Admins of one church, newest last. */
export async function listChurchAdmins(churchId: string): Promise<ChurchAdminRecord[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(churchAdmins)
    .where(eq(churchAdmins.churchId, churchId))
    .orderBy(asc(churchAdmins.createdAt));
  return rows.map(toAdminRecord);
}

/**
 * Provision a church: new permanent id, defaults, modules and status active.
 *
 * The first admin is provisioned through WorkOS — a WorkOS organization for the
 * church and an invitation email — and only the WorkOS ids are stored in Turso.
 * No password ever touches this database.
 */
export async function createChurch(input: NewChurchInput): Promise<ChurchResult> {
  const db = await getDb();
  const slug = normalizeSlug(input.slug || input.name);
  if (!slug) return { ok: false, error: "Slug is required." };

  try {
    const existing = await db.select({ id: churches.id }).from(churches);
    if (await slugTaken(slug)) return { ok: false, error: "That slug is already used." };

    let sequence = existing.length + 1;
    while (existing.some((row) => row.id === formatChurchId(slug, sequence))) sequence += 1;

    const row: typeof churches.$inferInsert = {
      id: formatChurchId(slug, sequence),
      name: input.name.trim(),
      slug,
      legalName: input.legalName?.trim() || null,
      country: input.country?.trim() || null,
      primaryColor: DEFAULT_PRIMARY_COLOR,
      accentColor: DEFAULT_ACCENT_COLOR,
      enabledModules: JSON.stringify(input.enabledModules),
      status: "active",
    };

    await db.insert(churches).values(row);
    const [saved] = await db.select().from(churches).where(eq(churches.id, row.id)).limit(1);
    if (!saved) return { ok: false, error: "The church was created but could not be read back." };

    // Baseline roles: a new church must not open empty with no roles at all.
    // A failure here never loses the church — it is reported as a warning.
    let roleWarning: string | undefined;
    try {
      await provisionDefaultRoles(saved.id);
    } catch (error) {
      roleWarning = `Church saved, but the default roles were not created: ${
        error instanceof Error ? error.message : String(error)
      }`;
    }

    const admin = input.admin;
    const adminWarning = admin ? await provisionFirstAdmin(saved, admin) : undefined;
    const admins = await listChurchAdmins(saved.id);
    const warning = [roleWarning, adminWarning].filter(Boolean).join(" ") || undefined;
    return { ok: true, church: toRecord(saved, admins), ...(warning ? { warning } : {}) };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * WorkOS first: organization + invitation. A failure never loses the church —
 * the admin row is saved as pending so the invitation can be resent later.
 */
async function provisionFirstAdmin(
  church: ChurchRow,
  admin: FirstAdminInput,
): Promise<string | undefined> {
  const db = await getDb();
  const email = admin.email.trim().toLowerCase();
  const org = await createWorkosOrganization(
    church.name,
    church.id,
    church.customDomain ?? undefined,
  );

  const invite = await inviteAdmin(email, org.ok ? org.data.id : null);
  const status = invite.ok ? "invited" : "pending";

  const rows = await db.select({ id: churchAdmins.id }).from(churchAdmins);
  let sequence = rows.length + 1;
  while (rows.some((row) => row.id === formatAdminId(church.slug, sequence))) sequence += 1;

  await db.insert(churchAdmins).values({
    id: formatAdminId(church.slug, sequence),
    churchId: church.id,
    email,
    fullName: admin.fullName.trim(),
    title: admin.title.trim() || "Church Administrator",
    roleSlug: "church-admin",
    status,
    workosUserId: invite.ok ? (invite.data.user_id ?? null) : null,
    workosInvitationId: invite.ok ? invite.data.id : null,
  });

  if (!invite.ok) return `Church saved, but the WorkOS invitation failed: ${invite.error}`;
  if (!org.ok) return `Invitation sent, but the WorkOS organization was not created: ${org.error}`;
  return undefined;
}

/** Invite or re-invite an admin for a church already in the platform. */
export async function inviteChurchAdmin(
  churchId: string,
  admin: FirstAdminInput,
): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return { ok: false, error: "That church no longer exists." };

    const email = admin.email.trim().toLowerCase();
    const existing = await db
      .select()
      .from(churchAdmins)
      .where(eq(churchAdmins.churchId, churchId));
    if (existing.some((row) => row.email === email)) {
      return { ok: false, error: "That email is already an admin of this church." };
    }

    const warning = await provisionFirstAdmin(church, admin);
    const admins = await listChurchAdmins(churchId);
    return { ok: true, church: toRecord(church, admins), ...(warning ? { warning } : {}) };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

async function slugTaken(slug: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select({ id: churches.id }).from(churches).where(eq(churches.slug, slug));
  return rows.length > 0;
}

/** Save the fields the /dev page changed. Unknown keys are ignored. */
export async function updateChurch(id: string, changes: ChurchChange): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const set: Partial<typeof churches.$inferInsert> = {};

    if (changes.name !== undefined) set.name = changes.name.trim();
    if (changes.customDomain !== undefined) set.customDomain = cleanDomain(changes.customDomain);
    if (changes.faviconUrl !== undefined) set.faviconUrl = emptyToNull(changes.faviconUrl);
    if (changes.logoUrl !== undefined) set.logoUrl = emptyToNull(changes.logoUrl);
    if (changes.primaryColor !== undefined) set.primaryColor = changes.primaryColor;
    if (changes.accentColor !== undefined) set.accentColor = changes.accentColor;
    if (changes.enabledModules !== undefined) set.enabledModules = JSON.stringify(changes.enabledModules);
    // Public welcome page. Text fields accept null, which clears them and lets
    // the page fall back to its neutral defaults.
    if (changes.welcomeMessage !== undefined) set.welcomeMessage = emptyToNull(changes.welcomeMessage);
    if (changes.serviceTimes !== undefined) {
      const times = parseServiceTimes(changes.serviceTimes);
      set.serviceTimes = times.length > 0 ? JSON.stringify(times) : null;
    }
    if (changes.campusAddress !== undefined) set.campusAddress = emptyToNull(changes.campusAddress);
    if (changes.contactPhone !== undefined) set.contactPhone = emptyToNull(changes.contactPhone);
    if (changes.givingUrl !== undefined) set.givingUrl = cleanUrl(changes.givingUrl);
    if (changes.status !== undefined && (churchStatuses as string[]).includes(changes.status)) {
      set.status = changes.status;
    }

    // A new custom domain goes through the automatic path (edge hostname +
    // certificate) instead of a plain column write.
    if (changes.customDomain !== undefined) {
      const current = await db
        .select({ customDomain: churches.customDomain })
        .from(churches)
        .where(eq(churches.id, id))
        .limit(1);
      const bare = cleanDomain(changes.customDomain);
      if (bare !== (current[0]?.customDomain ?? null)) {
        if (Object.keys(set).length > 0) await db.update(churches).set(set).where(eq(churches.id, id));
        return saveChurchDomain(id, bare);
      }
    }

    await db.update(churches).set(set).where(eq(churches.id, id));

    const [row] = await db.select().from(churches).where(eq(churches.id, id)).limit(1);
    if (!row) return { ok: false, error: "That church no longer exists." };
    const admins = await listChurchAdmins(id);
    return { ok: true, church: toRecord(row, admins) };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

function emptyToNull(value: string | null): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

/** A giving link is stored bare-host style: no javascript: or protocol tricks. */
function cleanUrl(value: string | null): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed) || /^javascript/i.test(trimmed)) return null;
  return trimmed;
}

/** Domains are stored bare: no protocol, no trailing slash, lowercase. */
function cleanDomain(value: string | null): string | null {
  const bare = (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  return bare || null;
}
