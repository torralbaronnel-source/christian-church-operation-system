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
import { lockSeatRefusal, removeSeatRefusal, type AdminSourceRow } from "./admin-directory";
import {
  createHeadlessWorkosUser,
  createWorkosOrganization,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
  updateWorkosUserProfile,
} from "./workos.server";
import { enrollAdminAsMember, findAdminMember, splitMemberName } from "./admin-enrollment.server";
import { generatePassword } from "./credential-password";
import { sendGeneratedPasswordEmail, sendPortalWelcomeEmail } from "./credential-email.server";
import {
  claimLoginForEmail,
  linkLoginIdentity,
  adminAlreadyOnChurch,
  addressHolders,
} from "./login-identity.server";
import { groupAddresses } from "./login-identity-directory";
import { skippedStep, stepsWarning, type ProvisionStep } from "./provisioning-steps";
import { seedTenantFinance, sendChurchWelcomeEmail } from "./tenant-provisioning.server";
import { saveChurchDomain } from "./church-domains.server";
import { DEFAULT_PLATFORM_DOMAIN } from "./platform-domain";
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
  | {
      ok: true;
      church: ChurchRecord;
      warning?: string;
      steps?: ProvisionStep[];
      /**
       * A password an operator just generated. It is handed back so the console
       * can read it out when the credential email is slow; it is never stored.
       */
      password?: string;
    }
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
        skippedStep(
          "workos-organization",
          "WorkOS organization",
          "skipped — no first admin was given.",
        ),
        skippedStep("workos-invitation", "Admin invitation", "skipped — no first admin was given."),
        skippedStep("admin-record", "Admin record", "skipped — no first admin was given."),
        skippedStep("portal-access", "Portal access", "skipped — no first admin was given."),
        skippedStep("admin-member", "Member roll", "skipped — no first admin was given."),
        skippedStep(
          "welcome-email",
          "Welcome email",
          "skipped — there is no address to send it to.",
        ),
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
      await db.update(churches).set({ workosOrgId: org.data.id }).where(eq(churches.id, church.id));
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

  // One login per address, and the password is the access.
  //
  // This address may already sign in to another church. Asking WorkOS again used
  // to mint a second account and mail an invitation that the person never needed.
  // Now there are exactly two outcomes:
  //   an identity already exists → adopt it, send no credential mail, and their
  //     existing password opens this church from the first second;
  //   no identity → create one headlessly with a generated password and mail the
  //     portal link, the address and that password through Resend.
  // WorkOS never sends the credential mail, so a church keeps its own branding
  // instead of a supplier's link.
  const claim = await claimLoginForEmail(email, church.id);
  if (!claim.ok) {
    steps.push({
      id: "login-identity",
      label: "Login identity",
      status: "warning",
      detail: `refused — ${claim.refusal}`,
    });
  }

  // The registry is asked FIRST, because it already knows this address — including
  // a platform operator who never ran a church of their own. Adopting that id is
  // the whole point: the new church is joined to the login that already exists,
  // nothing is invited, nothing is created, and the same password opens both.
  // It also keeps linking working when the WorkOS lookup itself is unavailable.
  const registeredId = claim.ok ? (claim.workosUserId ?? "").trim() : "";
  const found = registeredId ? null : await findWorkosStaff(email);
  if (found && !found.ok) {
    steps.push({
      id: "workos-identity",
      label: "Existing identity",
      status: "warning",
      detail: `could not look it up (${found.error}).`,
    });
  }
  const linked = registeredId
    ? { id: registeredId }
    : found?.ok
      ? found.data.data.find((row) => row.id)
      : undefined;

  const { firstName, lastName } = splitMemberName(admin.fullName);
  let workosUserId = linked?.id ?? null;
  let generated: string | null = null;

  if (linked) {
    steps.push({
      id: "workos-identity",
      label: "Existing login",
      status: "ok",
      detail: `${email} already signs in (${linked.id}), so that login was linked to this church. No invitation and no password change.`,
    });
  } else {
    generated = generatePassword();
    const created = await createHeadlessWorkosUser({
      email,
      password: generated,
      firstName,
      lastName,
    });
    if (created.ok) {
      workosUserId = created.data.id;
      steps.push({
        id: "workos-identity",
        label: "Login created",
        status: "ok",
        detail: `a password was set for ${email}; the credentials are mailed rather than invited.`,
      });
    } else {
      generated = null;
      steps.push({
        id: "workos-identity",
        label: "Login created",
        status: "warning",
        detail: `not created — ${created.error}`,
      });
    }
  }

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
    // A login with a password, or an adopted login, is usable at once. Only a
    // failed identity creation leaves this admin pending — and the report says so.
    status: workosUserId ? "active" : "pending",
    workosUserId,
    workosInvitationId: null,
  });

  // The registry now holds this address's identity, so the next church created
  // for this person links instead of creating — with no manual step.
  if (workosUserId) {
    await linkLoginIdentity({ email, workosUserId, churchId: church.id });
  }
  steps.push({
    id: "admin-record",
    label: "Admin record",
    status: "ok",
    detail: `${email} saved as church admin${workosUserId ? "" : " (login not ready yet)"}.`,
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
      const ids = await db
        .select({ id: people.id })
        .from(people)
        .where(eq(people.churchId, church.id));
      let sequence = ids.length + 1;
      while (ids.some((row) => row.id === formatPersonId(church.slug, sequence))) sequence += 1;
      await db.insert(people).values({
        id: formatPersonId(church.slug, sequence),
        churchId: church.id,
        // The identity the person signs in with follows them onto this church's
        // roll. Without it the new church cannot be entered on that same
        // password, which is the whole point of linking rather than creating again.
        workosUserId,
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
          : workosUserId
            ? `${email} can sign in as Church Administrator.`
            : `${email} has a portal row, but no login yet.`,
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

  // The credential mail carries the portal address, the address they sign in with
  // and — for a brand-new login — the generated password. A brand-new church has
  // no other way to learn any of it, since nobody can sign in to the console yet.
  // The reviewer can turn it off when they intend to hand the details over.
  if (!welcomeEmail) {
    steps.push(
      skippedStep("welcome-email", "Welcome email", "skipped — the reviewer turned it off."),
    );
    return;
  }

  // Only a password this run generated goes in a mail. An adopted login keeps the
  // password its other church gave it, and mailing a "temporary password" that
  // was never applied would lock somebody out of every church at once.
  const portalUrl = `https://${subdomainFor(church)}`;
  if (generated) {
    const mail = await sendPortalWelcomeEmail({
      to: email,
      churchName: church.name,
      fullName: admin.fullName.trim(),
      password: generated,
      loginUrl: portalUrl,
      roleName: admin.title.trim() || "Church Administrator",
      passwordSet: true,
    });
    steps.push(
      mail.ok
        ? {
            id: "welcome-email",
            label: "Credential email",
            status: "ok",
            detail: `sent to ${email} with the portal link, the address and the password.`,
          }
        : {
            id: "welcome-email",
            label: "Credential email",
            status: "warning",
            detail: `not sent — ${mail.error}. The password was still set; hand it over directly.`,
          },
    );
    return;
  }

  const mail = await sendChurchWelcomeEmail({
    churchName: church.name,
    adminName: admin.fullName.trim(),
    adminEmail: email,
    portalUrl,
    invitationSent: false,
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

/**
 * Add an admin to a church that already exists.
 *
 * The same path a brand-new church takes, deliberately: one code path means a
 * guardrail added there can never be missing here. An address that already signs
 * in anywhere is linked and mailed nothing — the password they have still works.
 * A new address gets one login with a generated password, mailed through Resend
 * instead of an invitation.
 */
export async function inviteChurchAdmin(
  churchId: string,
  admin: FirstAdminInput,
): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return { ok: false, error: "That church no longer exists." };

    const email = admin.email.trim().toLowerCase();
    // The platform-wide question, not just this church's own rows: the address may
    // already run three other churches and one platform console.
    if (await adminAlreadyOnChurch(churchId, email)) {
      return { ok: false, error: "That email is already an admin of this church." };
    }

    const steps: ProvisionStep[] = [];
    // Roles already exist on a church that is adding an admin, so the welcome
    // mail reports zero created rather than a number it cannot know.
    await provisionFirstAdmin(church, admin, steps, 0, parseModules(church.enabledModules).length);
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
    if (changes.enabledModules !== undefined)
      set.enabledModules = JSON.stringify(changes.enabledModules);
    // Public welcome page. Text fields accept null, which clears them and lets
    // the page fall back to its neutral defaults.
    if (changes.welcomeMessage !== undefined)
      set.welcomeMessage = emptyToNull(changes.welcomeMessage);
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
        if (Object.keys(set).length > 0)
          await db.update(churches).set(set).where(eq(churches.id, id));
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
  if (!ADMIN_EMAIL_PATTERN.test(email))
    return adminRefusal("That email address does not look right.");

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

    // A changed address must not become a second identity for someone else's
    // login. When the address already signs in somewhere else with a DIFFERENT
    // identity, saving it here would leave one address pointed at two logins —
    // exactly the state the Logins repair screen exists to undo. So the console
    // refuses rather than creating work for the next operator.
    if (email !== oldEmail) {
      const holders = await addressHolders();
      const entry = groupAddresses(holders).get(email);
      const ownIdentity = (admin.workosUserId ?? "").trim();
      const others = entry
        ? entry.rows.filter(
            (row) =>
              (row.workosUserId ?? "").trim() &&
              (row.workosUserId ?? "").trim() !== ownIdentity &&
              !(row.source === "admin" && row.rowId === adminId),
          )
        : [];
      if (others.length > 0) {
        return adminRefusal(
          "That email already signs in with a different account. Change the other account's email, or use a different address here.",
        );
      }
    }

    const title = changes.title.trim() || "Church Administrator";
    const phone = changes.phone?.trim() || null;
    // `undefined` means "leave the photo alone"; `null` means "remove it".
    const avatarPatch = changes.avatarUrl === undefined ? {} : { avatarUrl: changes.avatarUrl };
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
        .where(and(eq(people.churchId, churchId), sql`lower(trim(${people.email})) = ${oldEmail}`))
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
          .where(and(eq(people.churchId, churchId), sql`lower(trim(${people.email})) = ${email}`));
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

    // Invitations are retired: this platform never sends one, so there is nothing
    // at WorkOS to withdraw. A legacy `workos_invitation_id` left on an old row is
    // cleared here so no screen can read it as a live invitation. The password is
    // the only way in, and that is now the only truth the console reports.
    if (admin.workosInvitationId) {
      await db
        .update(churchAdmins)
        .set({ workosInvitationId: null })
        .where(eq(churchAdmins.id, adminId));
      steps.push({
        id: "workos-invitation",
        label: "Invitation",
        status: "ok",
        detail: "the old invitation reference was cleared — invitations are retired.",
      });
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
      steps.push(
        skippedStep("admin-member", "Member roll", "skipped — this church has no admins."),
      );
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

/**
 * Lock or unlock one church seat.
 *
 * The login is platform-wide, so this closes one door and not the account: the
 * same password still opens every other church that person runs. That is the whole
 * multi-church model — one login, many seats, each seat opened or shut on its own.
 *
 * The lock is real because both server gates already require
 * `people.status = "active"` for THIS church: `membershipsFor` never offers a
 * locked seat, and `verifyChurchSession` refuses a live session on its next
 * request. `people` is the portal row, not the member roll, so a lock never
 * touches someone's membership history.
 *
 * Refused when it would leave the church with no open admin — the same lockout
 * rule that governs removing a seat.
 */
export async function setTenantAdminLock(
  churchId: string,
  adminId: string,
  locked: boolean,
): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");

    const siblings = await db
      .select()
      .from(churchAdmins)
      .where(eq(churchAdmins.churchId, churchId));
    const [admin] = siblings.filter((row) => row.id === adminId);
    if (!admin) return adminRefusal("That admin is no longer on this church.");

    if (locked) {
      // The same rule and the same sentence the console prints, so the operator is
      // never shown one thing and refused for another.
      const rows: AdminSourceRow[] = siblings.map((row) => ({
        churchId,
        churchName: church.name,
        admin: {
          id: row.id,
          email: row.email,
          ...(row.fullName ? { fullName: row.fullName } : {}),
          ...(row.phone ? { phone: row.phone } : {}),
          ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
          ...(row.title ? { title: row.title } : {}),
          status: row.status,
          ...(row.workosUserId ? { workosUserId: row.workosUserId } : {}),
        },
      }));
      const refusal = lockSeatRefusal(rows, adminId);
      if (refusal) return adminRefusal(refusal);
    }

    const email = admin.email.trim().toLowerCase();
    const status = locked ? "locked" : "active";
    await db.update(churchAdmins).set({ status }).where(eq(churchAdmins.id, adminId));

    // The row the portal actually reads. Writing it here is what turns a label into
    // a refusal; leaving it alone would leave the door open with a "locked" badge on
    // it. Only this church's row is touched, so other churches are unaffected.
    if (email) {
      await db
        .update(people)
        .set({ status })
        .where(and(eq(people.churchId, churchId), sql`lower(trim(${people.email})) = ${email}`));
    }

    return {
      ok: true,
      church: toRecord(church, await listChurchAdmins(churchId)),
      steps: [
        {
          id: "admin-lock",
          label: locked ? "Seat locked" : "Seat unlocked",
          status: "ok",
          detail: locked
            ? `${email || "that admin"} can no longer enter ${church.name}. Their login and every other church they run are untouched.`
            : `${email || "that admin"} can sign in to ${church.name} again with the password they already have.`,
        },
      ],
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * Remove one admin seat from one church.
 *
 * Deliberately NOT a WorkOS deletion. The address is a platform-wide login, and
 * a person may run three churches — deleting the identity here would lock them
 * out of the other two. What is removed is this church's seat: the admin row, and
 * the portal row that only existed because of that seat.
 *
 * The member roll row is left in place. An admin is also a member of the church,
 * and removing their seat must not erase their membership history.
 *
 * Refused when it would leave a church with no admin at all: nobody could then
 * sign in to grant the next person access, which is a real lockout.
 */
export async function removeTenantAdmin(
  churchId: string,
  adminId: string,
): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");

    const siblings = await db.select().from(churchAdmins).where(eq(churchAdmins.churchId, churchId));
    const [admin] = siblings.filter((row) => row.id === adminId);
    if (!admin) return adminRefusal("That admin is no longer on this church.");

    // The same rule the console board prints. Sharing it keeps the sentence and
    // the refusal identical, so the operator is never told one thing and refused
    // for another.
    const rows: AdminSourceRow[] = siblings.map((row) => ({
      churchId,
      churchName: church.name,
      admin: {
        id: row.id,
        email: row.email,
        ...(row.fullName ? { fullName: row.fullName } : {}),
        ...(row.phone ? { phone: row.phone } : {}),
        ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
        ...(row.title ? { title: row.title } : {}),
        status: row.status,
        ...(row.workosUserId ? { workosUserId: row.workosUserId } : {}),
      },
    }));
    const refusal = removeSeatRefusal(rows, adminId);
    if (refusal) return adminRefusal(refusal);

    const email = admin.email.trim().toLowerCase();
    await db.delete(churchAdmins).where(eq(churchAdmins.id, adminId));

    // The portal row belongs to this church and this seat. It is removed only
    // when the address holds no other seat here, so a person who is somehow both
    // an admin twice in one church is not silently stripped of their access.
    if (email) {
      const stillHere = siblings.some(
        (row) => row.id !== adminId && row.email.trim().toLowerCase() === email,
      );
      if (!stillHere) {
        await db
          .delete(people)
          .where(
            and(eq(people.churchId, churchId), sql`lower(trim(${people.email})) = ${email}`),
          );
      }
    }

    return {
      ok: true,
      church: toRecord(church, await listChurchAdmins(churchId)),
      steps: [
        {
          id: "admin-remove",
          label: "Seat removed",
          status: "ok",
          detail: `${email || "that admin"} no longer administers ${church.name}. Their login and any other church they run are untouched.`,
        },
      ],
      warning: "Their login stays in place, so any other church they run still works.",
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * Give an admin a fresh password and mail it to them, in one press.
 *
 * The console used to make the operator copy a password out by hand. This does
 * what the portal does: generate one, set it in WorkOS, and send it through
 * Resend so the person has it in their inbox. The password is also returned so
 * the operator can read it out immediately if the mail is slow.
 *
 * The mail is a report about a change WorkOS already accepted, so a send failure
 * is recorded as a warning — never thrown, or the operator would be told nothing
 * happened while the old password no longer works.
 */
export async function resetTenantAdminPassword(
  churchId: string,
  adminId: string,
  actor: string,
): Promise<ChurchResult> {
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");
    const [admin] = await db
      .select()
      .from(churchAdmins)
      .where(and(eq(churchAdmins.id, adminId), eq(churchAdmins.churchId, churchId)))
      .limit(1);
    if (!admin) return adminRefusal("That admin is no longer on this church.");

    const password = generatePassword();
    const set = await setTenantAdminPassword(churchId, adminId, password);
    if (!set.ok) return set;

    const email = admin.email.trim().toLowerCase();
    const fullName = admin.fullName?.trim() || email;
    const link = loginUrlForChurch(church);
    const sent = await sendGeneratedPasswordEmail({
      to: email,
      churchName: church.name,
      fullName,
      password,
      loginUrl: link,
      generatedBy: actor,
    });

    const steps: ProvisionStep[] = [
      ...(set.steps ?? []),
      {
        id: "credential-mail",
        label: "Email",
        status: sent.ok ? ("ok" as const) : ("warning" as const),
        detail: sent.ok
          ? `the password was emailed to ${email}.`
          : `the password is set, but the email did not send: ${sent.error ?? "unknown"}. Read it out from here.`,
      },
    ];

    return {
      ok: true,
      church: set.church,
      steps,
      // The operator needs the value on screen: the mail may be delayed, and
      // reading it out is the fallback that keeps somebody from waiting.
      password,
      ...(sent.ok ? {} : { warning: "The password is set but the email did not send." }),
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/**
 * Point one church's admin seat at the login that is kept.
 *
 * This is the per-seat version of the Logins repair: an operator who sees a seat
 * sitting on a stale second account can fix that one seat without touching the
 * other churches the person runs. Additive — the row keeps its seat, its access
 * and its member number.
 */
export async function linkTenantAdminIdentity(
  churchId: string,
  adminId: string,
  workosUserId: string,
): Promise<ChurchResult> {
  const keep = (workosUserId ?? "").trim();
  if (!keep) return adminRefusal("Choose the login to keep.");
  try {
    const db = await getDb();
    const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
    if (!church) return adminRefusal("That church no longer exists.");
    const [admin] = await db
      .select()
      .from(churchAdmins)
      .where(and(eq(churchAdmins.id, adminId), eq(churchAdmins.churchId, churchId)))
      .limit(1);
    if (!admin) return adminRefusal("That admin is no longer on this church.");

    const email = admin.email.trim().toLowerCase();
    await db
      .update(churchAdmins)
      .set({ workosUserId: keep, status: "active" })
      .where(eq(churchAdmins.id, adminId));
    if (email) {
      await db
        .update(people)
        .set({ workosUserId: keep, status: "active" })
        .where(and(eq(people.churchId, churchId), sql`lower(trim(${people.email})) = ${email}`));
    }

    return {
      ok: true,
      church: toRecord(church, await listChurchAdmins(churchId)),
      steps: [
        {
          id: "admin-identity",
          label: "Login",
          status: "ok",
          detail: `${email} now signs in with ${keep}, so one password opens every church they run.`,
        },
      ],
    };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

/** The address a fresh password is handed over at: the church's own sign-in page. */
function loginUrlForChurch(church: {
  slug: string;
  customDomain: string | null;
  dnsStatus: string | null;
  sslStatus: string | null;
}): string {
  const custom = (church.customDomain ?? "").trim();
  if (custom && church.dnsStatus === "verified" && church.sslStatus === "verified") {
    return `https://${custom}/login`;
  }
  const base = (process.env["PLATFORM_DOMAIN"] ?? DEFAULT_PLATFORM_DOMAIN)
    .trim()
    .replace(/^['\"]|['\"]$/g, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  return `https://${church.slug}.${base}/login`;
}
