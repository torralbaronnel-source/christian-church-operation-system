import { asc, and, eq, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchAdmins, churches, churchMembers, people } from "./schema";
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  churchStatuses,
  formatAdminId,
  formatChurchId,
  normalizeSlug,
  parseServiceTimes,
  slugVerdict,
  subdomainFor,
  type AdminChange,
  type ChurchAdminRecord,
  type ChurchRecord,
  type ChurchStatus,
  type ServiceTime,
} from "./church-directory";
import {
  createHeadlessWorkosUser,
  createWorkosOrganization,
  findWorkosStaff,
  inviteAdmin,
  revokeInvitation,
  updateHeadlessWorkosPassword,
  updateWorkosUserProfile,
} from "./workos.server";
import { enrollAdminAsMember, findAdminMember, splitMemberName } from "./admin-enrollment.server";
import { claimLoginForEmail, linkLoginIdentity } from "./login-identity.server";
import { skippedStep, stepsWarning, type ProvisionStep } from "./provisioning-steps";
import { seedTenantFinance, sendChurchWelcomeEmail } from "./tenant-provisioning.server";
import { saveChurchDomain } from "./church-domains.server";
import { provisionDefaultRoles } from "@/features/permissions/default-roles.server";
import { formatPersonId } from "@/features/people/people-directory";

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
  /** Whether the welcome mail goes out. An operator can turn it off in review. */
  sendWelcomeEmail?: boolean | undefined;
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
  | { ok: true; church: ChurchRecord; warning?: string; steps?: ProvisionStep[] }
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
    phone: row.phone ?? undefined,
    avatarUrl: row.avatarUrl ?? undefined,
  };
}

/**
 * Attach each admin's permanent member number, matched case-insensitively.
 *
 * Read in one query for the whole church rather than one per admin, and by
 * `lower(email)` so an identity reporting `Pastor@church.org` still finds the
 * roll row stored as `pastor@church.org`. An admin with no roll row simply comes
 * back without `memberNo`, which the console renders as a warning.
 */
async function withMemberLinks(
  churchId: string,
  admins: ChurchAdminRecord[],
): Promise<ChurchAdminRecord[]> {
  if (admins.length === 0) return admins;
  const db = await getDb();
  const rows = await db
    .select({ email: churchMembers.email, memberNo: churchMembers.permanentMemberNo })
    .from(churchMembers)
    .where(eq(churchMembers.churchId, churchId));
  const byEmail = new Map<string, string>();
  for (const row of rows) {
    const key = (row.email ?? "").trim().toLowerCase();
    if (key) byEmail.set(key, row.memberNo);
  }
  return admins.map((admin) => {
    const memberNo = byEmail.get(admin.email.trim().toLowerCase());
    return memberNo ? { ...admin, memberNo } : admin;
  });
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
  const memberRows = await db
    .select({
      churchId: churchMembers.churchId,
      email: churchMembers.email,
      memberNo: churchMembers.permanentMemberNo,
    })
    .from(churchMembers);
  const memberByChurch = new Map<string, Map<string, string>>();
  for (const row of memberRows) {
    const key = (row.email ?? "").trim().toLowerCase();
    if (!key) continue;
    const perChurch = memberByChurch.get(row.churchId) ?? new Map<string, string>();
    perChurch.set(key, row.memberNo);
    memberByChurch.set(row.churchId, perChurch);
  }
  const byChurch = new Map<string, ChurchAdminRecord[]>();
  for (const admin of adminRows.map(toAdminRecord)) {
    const memberNo = memberByChurch.get(admin.churchId)?.get(admin.email.trim().toLowerCase());
    const list = byChurch.get(admin.churchId) ?? [];
    list.push(memberNo ? { ...admin, memberNo } : admin);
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
  return withMemberLinks(churchId, rows.map(toAdminRecord));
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
  // Same rule the console form uses, so a short, over-long or platform-reserved
  // address (api, www, files, edge…) can never become a tenant by any other route.
  const verdict = slugVerdict(slug);
  if (!verdict.ok) return { ok: false, error: verdict.message };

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

    // Every step after the row is reported separately, because each one can fail
    // on its own: a failed WorkOS invitation must not hide a missing cash
    // account, and the console shows the operator exactly what to retry.
    const steps: ProvisionStep[] = [
      {
        id: "database",
        label: "Church record",
        status: "ok",
        detail: `${saved.id} saved and active as ${saved.slug}.`,
      },
    ];

    let rolesCreated = 0;
    try {
      const seeded = await provisionDefaultRoles(saved.id);
      rolesCreated = seeded.created.length;
      steps.push({
        id: "roles",
        label: "Baseline roles",
        status: "ok",
        detail: `${seeded.created.length} roles with ${seeded.grants} permissions.`,
      });
    } catch (error) {
      steps.push({
        id: "roles",
        label: "Baseline roles",
        status: "warning",
        detail: `not created — ${reasonOf(error)}`,
      });
    }

    // A church with no account cannot lock its first offering batch, so finance
    // starts with a cash box and a bank account rather than an empty ledger.
    try {
      const seeded = await seedTenantFinance({ id: saved.id, slug: saved.slug });
      steps.push({
        id: "finance",
        label: "Money accounts",
        status: seeded.cashAccountId ? "ok" : "warning",
        detail: `${seeded.fundsCreated} funds, ${seeded.accountsCreated} accounts, cash box ${
          seeded.cashAccountId ? "ready" : "missing"
        }.`,
      });
    } catch (error) {
      steps.push({
        id: "finance",
        label: "Money accounts",
        status: "warning",
        detail: `not created — ${reasonOf(error)}`,
      });
    }

    const admin = input.admin;
    if (admin) {
      await provisionFirstAdmin(
        saved,
        admin,
        steps,
        rolesCreated,
        input.enabledModules.length,
        input.sendWelcomeEmail !== false,
      );
    } else {
      // Left out on purpose, and still listed: a missing row would read as a bug.
      steps.push(
        skippedStep("workos-organization", "WorkOS organization", "skipped — no first admin was given."),
        skippedStep("workos-invitation", "Admin invitation", "skipped — no first admin was given."),
        skippedStep("admin-record", "Admin record", "skipped — no first admin was given."),
        skippedStep("portal-access", "Portal access", "skipped — no first admin was given."),
        skippedStep("admin-member", "Member roll", "skipped — no first admin was given."),
        skippedStep("welcome-email", "Welcome email", "skipped — there is no address to send it to."),
      );
    }

    const admins = await listChurchAdmins(saved.id);
    const warning = stepsWarning(steps);
    return {
      ok: true,
      church: toRecord(saved, admins),
      steps,
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * WorkOS and Resend for the first admin, reported step by step.
 *
 * Order matters: the organization first (so the invitation can join it), then the
 * invitation, then the Turso row that points at both, then the welcome mail that
 * tells the pastor where their church now lives. A failure stops nothing — the
 * admin row is still written as pending so the invitation can be resent later.
 */
async function provisionFirstAdmin(
  church: ChurchRow,
  admin: FirstAdminInput,
  steps: ProvisionStep[],
  rolesCreated: number,
  modulesEnabled: number,
  welcomeEmail = true,
): Promise<void> {
  const db = await getDb();
  const email = admin.email.trim().toLowerCase();

  // One organization per church: reuse the stored id so inviting a second admin
  // never leaves the church split across two WorkOS organizations.
  let organizationId = church.workosOrgId ?? null;
  if (organizationId) {
    steps.push({
      id: "workos-organization",
      label: "WorkOS organization",
      status: "ok",
      detail: `existing organization ${organizationId} reused.`,
    });
  } else {
    const org = await createWorkosOrganization(
      church.name,
      church.id,
      church.customDomain ?? undefined,
    );
    if (org.ok) {
      organizationId = org.data.id;
      await db
        .update(churches)
        .set({ workosOrgId: org.data.id })
        .where(eq(churches.id, church.id));
      steps.push({
        id: "workos-organization",
        label: "WorkOS organization",
        status: "ok",
        detail: `${org.data.id} created.`,
      });
    } else {
      steps.push({
        id: "workos-organization",
        label: "WorkOS organization",
        status: "warning",
        detail: `not created — ${org.error}`,
      });
    }
  }

  // Identity is global; a church is not.
  //
  // This address may already sign in to another church. Inviting it again mints a
  // second WorkOS account for one person and leaves the church they already hold.
  // The registry is asked first: it is the one place that records "this address
  // is this login", and its unique index refuses a second claim outright. A real
  // identity is adopted, and only an address WorkOS has never seen is invited.
  const claim = await claimLoginForEmail(email, church.id);
  if (!claim.ok) {
    steps.push({
      id: "login-identity",
      label: "Login identity",
      status: "warning",
      detail: `refused — ${claim.refusal}`,
    });
  }

  const found = await findWorkosStaff(email);
  if (!found.ok) {
    steps.push({
      id: "workos-identity",
      label: "Existing identity",
      status: "warning",
      detail: `could not look it up (${found.error}), so a separate invitation was sent instead.`,
    });
  }
  const linked = found.ok ? found.data.data.find((row) => row.id) : undefined;

  const invite = linked ? null : await inviteAdmin(email, organizationId);
  steps.push(
    linked
      ? {
          id: "workos-identity",
          label: "Existing identity",
          status: "ok",
          detail: `${email} already has a login (${linked.id}), so it was linked to this church instead of invited again.`,
        }
      : invite && invite.ok
        ? {
            id: "workos-invitation",
            label: "Admin invitation",
            status: "ok",
            detail: `invitation emailed to ${email}.`,
          }
        : {
            id: "workos-invitation",
            label: "Admin invitation",
            status: "warning",
            detail: `not sent — ${invite ? invite.error : "WorkOS did not answer."}`,
          },
  );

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
    // An adopted identity already holds a password, so this admin is active the
    // moment the church exists — no invitation is waiting to be accepted.
    status: linked ? "active" : invite && invite.ok ? "invited" : "pending",
    workosUserId: linked ? linked.id : invite && invite.ok ? (invite.data.user_id ?? null) : null,
    workosInvitationId: !linked && invite && invite.ok ? invite.data.id : null,
  });

  // The registry now holds this address's identity, so the next church created
  // for this person links instead of inviting — with no manual step.
  await linkLoginIdentity({
    email,
    workosUserId: linked?.id ?? (invite && invite.ok ? (invite.data.user_id ?? "") : ""),
    churchId: church.id,
  });
  steps.push({
    id: "admin-record",
    label: "Admin record",
    status: "ok",
    detail: `${email} saved as church admin${linked || (invite && invite.ok) ? "" : " (invitation still pending)"}.`,
  });

  // A WorkOS invitation is not enough to sign in: the portal looks the person up
  // on this church's own roll, so without a people row the pastor sets a password
  // and is then told "invalid email, password, or church access".
  try {
    const already = await db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.churchId, church.id), eq(people.email, email)))
      .limit(1);
    if (already.length > 0) {
      steps.push({
        id: "portal-access",
        label: "Portal access",
        status: "ok",
        detail: `${email} already had portal access.`,
      });
    } else {
      const ids = await db.select({ id: people.id }).from(people).where(eq(people.churchId, church.id));
      let sequence = ids.length + 1;
      while (ids.some((row) => row.id === formatPersonId(church.slug, sequence))) sequence += 1;
      await db.insert(people).values({
        id: formatPersonId(church.slug, sequence),
        churchId: church.id,
        // The identity the person already signs in with follows them onto this
        // church's roll. Without it the new church cannot be entered on that
        // same password, which is the whole point of linking rather than inviting.
        workosUserId: linked?.id ?? null,
        email,
        fullName: admin.fullName.trim(),
        title: admin.title.trim() || "Church Administrator",
        roleSlug: "church-admin",
        status: "active",
      });
      steps.push({
        id: "portal-access",
        label: "Portal access",
        status: "ok",
        detail: linked
          ? `${email} can sign in here with the login they already have.`
          : `${email} can sign in as Church Administrator.`,
      });
    }
  } catch (error) {
    steps.push({
      id: "portal-access",
      label: "Portal access",
      status: "warning",
      detail: `not created — ${reasonOf(error)}`,
    });
  }

  // "No admin without a member": the person who runs this church is also on its
  // roll, with a permanent number, or the pastor is invisible in the Member
  // Directory they are meant to administer.
  try {
    const enrolled = await enrollAdminAsMember({
      churchId: church.id,
      fullName: admin.fullName,
      email,
      title: admin.title,
    });
    steps.push(
      enrolled.ok
        ? {
            id: "admin-member",
            label: "Member roll",
            status: "ok",
            detail: enrolled.link.created
              ? `enrolled as ${enrolled.link.memberNo}.`
              : `already on the roll as ${enrolled.link.memberNo}.`,
          }
        : {
            id: "admin-member",
            label: "Member roll",
            status: "warning",
            detail: `not enrolled — ${enrolled.error}`,
          },
    );
  } catch (error) {
    steps.push({
      id: "admin-member",
      label: "Member roll",
      status: "warning",
      detail: `not enrolled — ${reasonOf(error)}`,
    });
  }

  // The welcome mail carries the portal address: a brand-new church has no other
  // way to learn it, since nobody can sign in to the console yet. The reviewer
  // can turn it off when they intend to hand the details over themselves.
  if (!welcomeEmail) {
    steps.push(
      skippedStep("welcome-email", "Welcome email", "skipped — the reviewer turned it off."),
    );
    return;
  }
  // An adopted identity already holds its password, so there is no invitation
  // waiting to be opened: the mail tells them to sign in, not to look for one.
  const invited = !linked && Boolean(invite && invite.ok);
  const mail = await sendChurchWelcomeEmail({
    churchName: church.name,
    adminName: admin.fullName.trim(),
    adminEmail: email,
    portalUrl: `https://${subdomainFor(church)}`,
    invitationSent: invited,
    rolesCreated,
    modulesEnabled,
  });
  steps.push(
    mail.ok
      ? {
          id: "welcome-email",
          label: "Welcome email",
          status: "ok",
          detail: `sent to ${email}.`,
        }
      : {
          id: "welcome-email",
          label: "Welcome email",
          status: "warning",
          detail: `not sent — ${mail.error}`,
        },
  );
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

    const steps: ProvisionStep[] = [];
    // Roles already exist on a church that is adding an admin, so the welcome
    // mail reports zero created rather than a number it cannot know.
    await provisionFirstAdmin(
      church,
      admin,
      steps,
      0,
      parseModules(church.enabledModules).length,
    );
    const admins = await listChurchAdmins(churchId);
    const warning = stepsWarning(steps);
    return {
      ok: true,
      church: toRecord(church, admins),
      steps,
      ...(warning ? { warning } : {}),
    };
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

/* ------------------------------------------------------------ admin authority */

/**
 * The platform owner's register of reasons a change is refused. Each one is a
 * sentence the console can show as-is.
 */
const ADMIN_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function adminRefusal(message: string): { ok: false; error: string } {
  return { ok: false, error: message };
}

/**
 * Change one admin's details across every table that holds them.
 *
 * Four places remember an admin: `church_admins` (the console's pointer),
 * `people` (portal sign-in and RBAC), `church_members` (the Member Directory) and
 * WorkOS (the identity). They are written in that order, and the roll row is
 * created when missing — an admin edited here is never left off the roll.
 *
 * A refused identity update is reported as a warning beside a saved record, not
 * as a failure: the church's own copy of the name is already correct, and telling
 * the operator nothing was saved would be wrong.
 */
export async function updateTenantAdmin(
  churchId: string,
  adminId: string,
  changes: AdminChange,
): Promise<ChurchResult> {
  const fullName = changes.fullName.trim();
  const email = changes.email.trim().toLowerCase();
  if (fullName.length < 2) return adminRefusal("Enter the admin's full name.");
  if (!ADMIN_EMAIL_PATTERN.test(email)) return adminRefusal("That email address does not look right.");

  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");

    const [admin] = await db
      .select()
      .from(churchAdmins)
      .where(and(eq(churchAdmins.id, adminId), eq(churchAdmins.churchId, churchId)))
      .limit(1);
    if (!admin) return adminRefusal("That admin no longer exists on this church.");

    const oldEmail = admin.email.trim().toLowerCase();
    const siblings = await db
      .select({ id: churchAdmins.id, email: churchAdmins.email })
      .from(churchAdmins)
      .where(eq(churchAdmins.churchId, churchId));
    if (siblings.some((row) => row.id !== adminId && row.email.trim().toLowerCase() === email)) {
      return adminRefusal("Another admin of this church already uses that email.");
    }

    const title = changes.title.trim() || "Church Administrator";
    const phone = changes.phone?.trim() || null;
    // `undefined` means "leave the photo alone"; `null` means "remove it".
    const avatarPatch =
      changes.avatarUrl === undefined ? {} : { avatarUrl: changes.avatarUrl };
    const status = changes.status;
    const personStatus = status === "revoked" || status === "pending" ? "inactive" : "active";

    await db
      .update(churchAdmins)
      .set({ fullName, email, title, phone, status, ...avatarPatch })
      .where(eq(churchAdmins.id, adminId));

    // The portal row is matched on the OLD address: that is the row this person
    // signs in with today, and after this call it must answer to the new one.
    if (oldEmail) {
      const [person] = await db
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.churchId, churchId),
            sql`lower(trim(${people.email})) = ${oldEmail}`,
          ),
        )
        .limit(1);
      if (person) {
        await db
          .update(people)
          .set({ fullName, email, phone, title, status: personStatus, ...avatarPatch })
          .where(eq(people.id, person.id));
      }
    }

    const steps: ProvisionStep[] = [
      {
        id: "admin-record",
        label: "Admin record",
        status: "ok",
        detail: `${email} saved as ${title}.`,
      },
    ];

    // The Member Directory row, updated in place or created if it never existed.
    const member = oldEmail ? await findAdminMember(churchId, oldEmail) : null;
    if (member) {
      const { firstName, lastName } = splitMemberName(fullName);
      await db
        .update(churchMembers)
        .set({
          title,
          firstName,
          lastName,
          email,
          phone,
          status: personStatus === "inactive" ? "inactive" : "active",
          ...avatarPatch,
        })
        .where(eq(churchMembers.id, member.id));
      steps.push({
        id: "admin-member",
        label: "Member roll",
        status: "ok",
        detail: `updated on the roll as ${member.memberNo}.`,
      });
    } else {
      const enrolled = await enrollAdminAsMember({ churchId, fullName, email, title, phone });
      steps.push(
        enrolled.ok
          ? {
              id: "admin-member",
              label: "Member roll",
              status: "ok",
              detail: enrolled.link.created
                ? `enrolled as ${enrolled.link.memberNo}.`
                : `already on the roll as ${enrolled.link.memberNo}.`,
            }
          : {
              id: "admin-member",
              label: "Member roll",
              status: "warning",
              detail: `not enrolled — ${enrolled.error}`,
            },
      );
    }

    if (admin.workosUserId) {
      const { firstName, lastName } = splitMemberName(fullName);
      const identity = await updateWorkosUserProfile(admin.workosUserId, {
        email,
        firstName,
        lastName,
      });
      steps.push(
        identity.ok
          ? {
              id: "workos-identity",
              label: "Identity",
              status: "ok",
              detail: `WorkOS profile for ${email} updated.`,
            }
          : {
              id: "workos-identity",
              label: "Identity",
              status: "warning",
              detail: `saved here but WorkOS refused it — ${identity.error}`,
            },
      );
    } else {
      steps.push({
        id: "workos-identity",
        label: "Identity",
        status: "skipped",
        detail: "skipped — this admin has no WorkOS identity yet.",
      });
    }

    const admins = await listChurchAdmins(churchId);
    const warning = stepsWarning(steps);
    return {
      ok: true,
      church: toRecord(church, admins),
      steps,
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * Set an admin's password directly, with no invitation email.
 *
 * Three cases, in order of certainty:
 *  1. The admin already has a WorkOS identity — the password is replaced.
 *  2. An identity exists for that address but was never linked — it is adopted,
 *     never duplicated, so the person keeps one login.
 *  3. No identity at all — one is created with the password already set, so the
 *     pastor can sign in immediately instead of waiting on an invitation.
 *
 * The identity id is written back to both the admin row and the person row, so
 * the next password change takes the short path.
 */
export async function setTenantAdminPassword(
  churchId: string,
  adminId: string,
  password: string,
): Promise<ChurchResult> {
  if (password.trim().length < 8) {
    return adminRefusal("Use at least 8 characters for the password.");
  }

  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");

    const [admin] = await db
      .select()
      .from(churchAdmins)
      .where(and(eq(churchAdmins.id, adminId), eq(churchAdmins.churchId, churchId)))
      .limit(1);
    if (!admin) return adminRefusal("That admin no longer exists on this church.");

    const email = admin.email.trim().toLowerCase();
    const fullName = admin.fullName?.trim() || email;
    const { firstName, lastName } = splitMemberName(fullName);
    const steps: ProvisionStep[] = [];

    let workosUserId = admin.workosUserId;
    let how = "";

    if (workosUserId) {
      const reset = await updateHeadlessWorkosPassword(workosUserId, password);
      if (!reset.ok) return { ok: false, error: reset.error };
      how = "password replaced on the linked identity";
    } else {
      const existing = await findWorkosStaff(email);
      const found = existing.ok ? existing.data.data[0] : undefined;
      if (found?.id) {
        workosUserId = found.id;
        const reset = await updateHeadlessWorkosPassword(found.id, password);
        if (!reset.ok) return { ok: false, error: reset.error };
        how = "existing identity adopted and its password replaced";
      } else {
        const created = await createHeadlessWorkosUser({ email, password, firstName, lastName });
        if (!created.ok) return { ok: false, error: created.error };
        workosUserId = created.data.id;
        how = "identity created with this password";
      }

      await db
        .update(churchAdmins)
        .set({ workosUserId, status: "active" })
        .where(eq(churchAdmins.id, adminId));
      if (email) {
        await db
          .update(people)
          .set({ workosUserId, status: "active" })
          .where(
            and(
              eq(people.churchId, churchId),
              sql`lower(trim(${people.email})) = ${email}`,
            ),
          );
      }
    }

    steps.push({
      id: "workos-password",
      label: "Password",
      status: "ok",
      detail: `${how} for ${email}.`,
    });

    // A password is the access itself, so an admin still filed as "invited" or
    // "pending" is now simply active. A suspended or revoked admin is left alone:
    // setting a password must never quietly reopen access someone closed.
    if (admin.status === "invited" || admin.status === "pending") {
      await db.update(churchAdmins).set({ status: "active" }).where(eq(churchAdmins.id, adminId));
    }

    // The name goes on the identity too. An admin created by an invitation has
    // no first or last name in WorkOS, so WorkOS showed a nameless account
    // beside a full name in CCOS. A failure here never hides a set password.
    if (workosUserId) {
      const named = await updateWorkosUserProfile(workosUserId, { firstName, lastName });
      if (!named.ok) {
        steps.push({
          id: "workos-identity",
          label: "Identity name",
          status: "warning",
          detail: `the password was set, but the name on the identity did not update: ${named.error}`,
        });
      }
    }

    // A working password and an open invitation cannot both be right. WorkOS kept
    // the unaccepted invitation pending, and the console read that as "invited" —
    // the state that made an admin who could sign in look like she had no account
    // at all. Withdrawing it leaves one truth: this admin signs in with a password.
    if (admin.workosInvitationId) {
      const revoked = await revokeInvitation(admin.workosInvitationId);
      if (revoked.ok) {
        await db
          .update(churchAdmins)
          .set({ workosInvitationId: null })
          .where(eq(churchAdmins.id, adminId));
        steps.push({
          id: "workos-invitation",
          label: "Invitation",
          status: "ok",
          detail: "the unaccepted invitation was withdrawn — the password replaces it.",
        });
      } else {
        steps.push({
          id: "workos-invitation",
          label: "Invitation",
          status: "warning",
          detail: `the old invitation is still open (${revoked.error}); the password works regardless.`,
        });
      }
    }

    const admins = await listChurchAdmins(churchId);
    return { ok: true, church: toRecord(church, admins), steps };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * Reconcile a church's admins onto its member roll.
 *
 * Used for churches provisioned before the rule existed, and as the "Enroll"
 * action beside an admin flagged missing. Idempotent: running it twice changes
 * nothing the second time.
 */
export async function syncAdminsIntoMemberRoll(churchId: string): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");

    const admins = await db.select().from(churchAdmins).where(eq(churchAdmins.churchId, churchId));
    const steps: ProvisionStep[] = [];
    let enrolled = 0;
    let alreadyThere = 0;

    for (const admin of admins) {
      const result = await enrollAdminAsMember({
        churchId,
        fullName: admin.fullName?.trim() || admin.email,
        email: admin.email,
        title: admin.title?.trim() || "Church Administrator",
        phone: admin.phone,
      });
      if (result.ok) {
        if (result.link.created) {
          enrolled += 1;
          steps.push({
            id: `admin-member-${admin.id}`,
            label: admin.email,
            status: "ok",
            detail: `enrolled as ${result.link.memberNo}.`,
          });
        } else {
          alreadyThere += 1;
        }
      } else {
        steps.push({
          id: `admin-member-${admin.id}`,
          label: admin.email,
          status: "warning",
          detail: `not enrolled — ${result.error}`,
        });
      }
    }

    if (admins.length === 0) {
      steps.push(skippedStep("admin-member", "Member roll", "skipped — this church has no admins."));
    } else if (enrolled === 0 && alreadyThere === admins.length) {
      steps.push({
        id: "admin-member",
        label: "Member roll",
        status: "ok",
        detail: `all ${admins.length} admins were already on the roll.`,
      });
    }

    const warning = stepsWarning(steps);
    return {
      ok: true,
      church: toRecord(church, await listChurchAdmins(churchId)),
      steps,
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}
