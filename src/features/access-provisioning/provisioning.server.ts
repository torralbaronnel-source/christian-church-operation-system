import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { DEFAULT_PLATFORM_DOMAIN } from "@/lib/platform-domain";
import {
  auditLogs,
  churchAuthSessions,
  churchMembers,
  churches,
  people,
  personRoleAssignments,
  roles,
} from "@/lib/schema";
import {
  authenticatePassword,
  createHeadlessWorkosUser,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
  workosConfigured,
} from "@/lib/workos.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { requestIdentity } from "@/lib/auth-session.server";
import {
  generateTempPassword,
  validatePassword,
  type CredentialSlip,
} from "./credential-directory";

// Server-only work for the credential handover engine.
//
// WorkOS stays invisible to the church: the browser never holds `WORKOS_API_KEY`,
// and nothing here returns a WorkOS invitation link. Turso never stores a
// password — the `people` row only points at the identity by `workosUserId`.
// Passwords travel in the response once, for the credential slip, and are
// written to the audit trail as "changed", never as a value.

export type ProvisionInput = {
  memberId: string;
  email?: string | null | undefined;
  password?: string | null | undefined;
  roleSlug?: string | null | undefined;
  title?: string | null | undefined;
};

export type ProvisionResult = {
  person: { id: string; fullName: string; email: string; roleSlug: string; title: string | null };
  credentials: CredentialSlip;
};

export type UnlinkedMember = {
  id: string;
  permanentMemberNo: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
};

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** A plausible address, checked here so the dialog cannot save a typo as a login. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function churchById(churchId: string) {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
  return church ?? null;
}

/**
 * The church address a member signs in at: its own domain once verified, else
 * the platform subdomain. Same rule the dev console's login link uses, so the
 * slip never points somewhere the member cannot reach.
 */
function loginUrlFor(church: {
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
    .replace(/^['"]|['"]$/g, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  return `https://${church.slug}.${base}/login`;
}

async function roleName(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const [row] = await db
    .select({ name: roles.name })
    .from(roles)
    .where(and(eq(roles.churchId, churchId), eq(roles.slug, slug)))
    .limit(1);
  return row?.name ?? slug;
}

/** `ppl_<slug>_<nn>` — the same shape the console's People Desk writes. */
async function nextPersonId(churchId: string, slug: string): Promise<string> {
  const db = await getDb();
  const rows = await db.select({ id: people.id }).from(people).where(eq(people.churchId, churchId));
  let sequence = rows.length + 1;
  let candidate = `ppl_${slug}_${String(sequence).padStart(2, "0")}`;
  while (rows.some((row) => row.id === candidate)) {
    sequence += 1;
    candidate = `ppl_${slug}_${String(sequence).padStart(2, "0")}`;
  }
  return candidate;
}

/**
 * Members of this church who have no portal account yet.
 *
 * The match is on email, because that is the login: a member whose email already
 * appears in `people` for this church already has access. A member with no email
 * on file still appears — the admin types one in the dialog, and it is saved back
 * to the CRM record.
 */
export async function listUnlinkedMembers(churchId: string, query = ""): Promise<UnlinkedMember[]> {
  const db = await getDb();
  const [memberRows, personRows] = await Promise.all([
    db.select().from(churchMembers).where(eq(churchMembers.churchId, churchId)),
    db.select({ email: people.email }).from(people).where(eq(people.churchId, churchId)),
  ]);
  const taken = new Set(personRows.map((row) => normalizeEmail(row.email)));
  const needle = query.trim().toLowerCase();

  return memberRows
    .filter((member) => member.status !== "inactive")
    .filter((member) => {
      const email = (member.email ?? "").trim();
      // No email on file cannot be matched, so the member stays offerable.
      return !email || !taken.has(normalizeEmail(email));
    })
    .filter((member) => {
      if (!needle) return true;
      const name = `${member.firstName} ${member.lastName}`.toLowerCase();
      return name.includes(needle) || member.permanentMemberNo.toLowerCase().includes(needle);
    })
    .slice(0, 40)
    .map((member) => ({
      id: member.id,
      permanentMemberNo: member.permanentMemberNo,
      fullName: `${member.firstName} ${member.lastName}`.trim(),
      email: member.email,
      phone: member.phone,
      status: member.status,
    }));
}

/**
 * Creates the portal account for one CRM member and returns the slip.
 *
 * Order matters: the WorkOS identity is created first, because a Turso row pointing
 * at an identity that was never made would deny a member a login they were told
 * they had. An existing identity for the same address is reused and re-passworded
 * instead of duplicated — two WorkOS users on one email is a support ticket nobody
 * can untangle later.
 */
export async function provisionMemberAccess(
  churchId: string,
  input: ProvisionInput,
  actor: string,
): Promise<ProvisionResult> {
  if (!workosConfigured())
    throw new Error("Sign-in is not configured on the API, so no account can be created.");
  const db = await getDb();
  const church = await churchById(churchId);
  if (!church) throw new Error("Church not found");

  const [member] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.id, input.memberId), eq(churchMembers.churchId, churchId)));
  if (!member) throw new Error("That member belongs to another church.");

  const email = normalizeEmail(input.email ?? member.email ?? "");
  if (!email) throw new Error("Enter the member's email address — it becomes their login.");
  if (!EMAIL_PATTERN.test(email)) throw new Error("That email address does not look right.");

  const typed = (input.password ?? "").trim();
  const problem = typed ? validatePassword(typed) : null;
  if (problem) throw new Error(problem);
  // The server generates what it sends. A client that posts nothing gets a
  // server-made password, so the strength never depends on the screen.
  const password = typed || generateTempPassword();

  const roleSlug = (input.roleSlug ?? "").trim() || "member";
  const existingEmployees = await db
    .select({ id: people.id, email: people.email })
    .from(people)
    .where(eq(people.churchId, churchId));
  if (existingEmployees.some((row) => normalizeEmail(row.email) === email)) {
    throw new Error("Someone in this church already signs in with that email.");
  }

  const found = await findWorkosStaff(email);
  if (!found.ok) throw new Error(found.error);
  const existing = found.data.data[0];

  let workosUserId: string;
  if (existing) {
    const updated = await updateHeadlessWorkosPassword(existing.id, password);
    if (!updated.ok) throw new Error(updated.error);
    workosUserId = existing.id;
  } else {
    const created = await createHeadlessWorkosUser({
      email,
      password,
      firstName: member.firstName,
      lastName: member.lastName,
    });
    if (!created.ok) throw new Error(created.error);
    workosUserId = created.data.id;
  }

  const personId = await nextPersonId(churchId, church.slug);
  const title = (input.title ?? member.title ?? "").trim() || null;
  const fullName = `${member.firstName} ${member.lastName}`.trim();
  const roleRows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.churchId, churchId), eq(roles.slug, roleSlug)))
    .limit(1);
  const roleId = roleRows[0]?.id;

  await db.transaction(async (tx) => {
    await tx.insert(people).values({
      id: personId,
      churchId,
      workosUserId,
      fullName,
      email,
      title,
      roleSlug,
      status: "active",
      phone: member.phone,
    });
    // The base role is what grants module permissions; a church without that
    // role seeded yet leaves the person ungranted rather than failing here.
    if (roleId) {
      await tx
        .insert(personRoleAssignments)
        .values({ id: crypto.randomUUID(), churchId, personId, roleId });
    }
    // The email is now the login, so the CRM record must carry it too — otherwise
    // the member list would still show them as having no address on file.
    if (!member.email)
      await tx.update(churchMembers).set({ email }).where(eq(churchMembers.id, member.id));
    await tx.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actor,
      action: "create",
      entity: "people",
      entityId: personId,
      churchId,
      summary: `Gave ${fullName} portal access (${roleSlug}) from CRM member ${member.permanentMemberNo}`,
      beforeJson: JSON.stringify({ portalAccess: false }),
      afterJson: JSON.stringify({ portalAccess: true, email, roleSlug, workosUserId }),
    });
  });

  return {
    person: { id: personId, fullName, email, roleSlug, title },
    credentials: {
      churchName: church.name,
      loginUrl: loginUrlFor(church),
      email,
      password,
      roleName: await roleName(churchId, roleSlug),
      fullName,
    },
  };
}

/**
 * Sets a new password for an existing portal person, from the admin side.
 *
 * An identity with no `workosUserId` predates the headless flow: its password
 * cannot be set because there is nothing to set it on, and it is sent to
 * provisioning instead of being silently "reset".
 */
export async function resetPersonPassword(
  churchId: string,
  personId: string,
  customPassword: string | null,
  actor: string,
): Promise<CredentialSlip> {
  if (!workosConfigured()) throw new Error("Sign-in is not configured on the API.");
  const db = await getDb();
  const church = await churchById(churchId);
  if (!church) throw new Error("Church not found");

  const [person] = await db
    .select()
    .from(people)
    .where(and(eq(people.id, personId), eq(people.churchId, churchId)));
  if (!person) throw new Error("That person belongs to another church.");
  if (!person.workosUserId) {
    throw new Error(
      `${person.fullName} has no sign-in account yet. Give them portal access first.`,
    );
  }

  const typed = (customPassword ?? "").trim();
  const problem = typed ? validatePassword(typed) : null;
  if (problem) throw new Error(problem);
  const password = typed || generateTempPassword();

  const updated = await updateHeadlessWorkosPassword(person.workosUserId, password);
  if (!updated.ok) throw new Error(updated.error);

  await writeAudit({
    action: "update",
    entity: "people",
    entityId: person.id,
    churchId,
    actor,
    summary: `Set a new portal password for ${person.fullName}`,
    before: { passwordSource: "previous" },
    after: { passwordSource: typed ? "admin-typed" : "server-generated" },
  }).catch(() => undefined);

  return {
    churchName: church.name,
    loginUrl: loginUrlFor(church),
    email: person.email,
    password,
    roleName: await roleName(churchId, person.roleSlug),
    fullName: person.fullName,
  };
}

/**
 * A member changing their own password from `/settings`.
 *
 * The current password is verified against WorkOS before anything is written,
 * so possession of a session alone cannot overwrite the password and lock the
 * real owner out. Every other session of this person is revoked afterwards — a
 * stolen cookie should stop working the moment the password changes.
 */
export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ message: string }> {
  const identity = await requestIdentity();
  if (!identity.session) throw new Error("Sign in required.");
  if (identity.session.isPlatform)
    throw new Error("Use the developer console to change a platform password.");

  const problem = validatePassword(newPassword);
  if (problem) throw new Error(problem);
  const current = currentPassword.trim();
  if (!current) throw new Error("Enter your current password.");

  const person = identity.session.person;
  if (!person.workosUserId)
    throw new Error("This account has no sign-in identity yet. Ask a church admin to set one up.");

  const verified = await authenticatePassword(person.email, current);
  if (!verified.ok) throw new Error("That current password is not right.");

  const updated = await updateHeadlessWorkosPassword(person.workosUserId, newPassword.trim());
  if (!updated.ok) throw new Error(updated.error);

  await revokeOtherSessions(person.workosUserId, identity.session.claims?.jti ?? null);
  await writeAudit({
    action: "update",
    entity: "people",
    entityId: person.id,
    churchId: identity.session.church.id,
    actor: person.id,
    summary: `${person.fullName} changed their own portal password`,
    before: { passwordSource: "previous" },
    after: { passwordSource: "self-service" },
  }).catch(() => undefined);

  return { message: "Password updated. Other devices were signed out." };
}

/** Keeps the session that changed the password; drops the rest of this person's. */
async function revokeOtherSessions(workosUserId: string, keepId: string | null): Promise<void> {
  const db = await getDb();
  const rows = await db
    .select({ id: churchAuthSessions.id })
    .from(churchAuthSessions)
    .where(eq(churchAuthSessions.workosUserId, workosUserId));
  const doomed = rows.filter((row) => row.id !== keepId);
  if (!doomed.length) return;
  for (const row of doomed)
    await db.delete(churchAuthSessions).where(eq(churchAuthSessions.id, row.id));
}
