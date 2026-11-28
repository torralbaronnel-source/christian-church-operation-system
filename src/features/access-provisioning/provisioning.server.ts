import { and, eq, inArray, ne } from "drizzle-orm";
import { getCookie } from "@tanstack/react-start/server";
import { getDb } from "@/lib/db.server";
import { DEFAULT_PLATFORM_DOMAIN } from "@/lib/platform-domain";
import {
  auditLogs,
  churchAdmins,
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
import { claimLoginForEmail, linkLoginIdentity } from "@/lib/login-identity.server";
import { requestIdentity } from "@/lib/auth-session.server";
import { ownsRecordOf, readScope } from "@/lib/church-scope.server";
import { churchTagFor } from "@/features/organization/shared-scope";
import { unknownRoleMessage } from "./role-options";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { emailConfigured, sendTransactionalEmail } from "@/lib/email.server";
import {
  sendGeneratedPasswordEmail,
  sendPortalWelcomeEmail,
} from "@/lib/credential-email.server";
import {
  clearPasswordFailures,
  passwordAttemptBlocked,
  passwordAttemptKeys,
  recordPasswordFailure,
} from "@/lib/password-throttle.server";
import {
  buildPasswordChangedEmail,
  passwordChangedSubject,
  passwordChangedText,
  philippineTimestamp,
} from "@/lib/email-templates";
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
  /** The church whose roll this member stands on, which is where their seat is filed. */
  churchId: string;
  /** That church's name, so a mother church's picker says whose roll a person is on. */
  churchName: string | null;
  /**
   * True when the member stands on a daughter church rather than the open one.
   * False for the church's own members, so a single-church picker reads as before.
   */
  fromDaughter: boolean;
  /**
   * True when this address already opens a sign-in somewhere else in the
   * organization.
   *
   * The member is still offered here, because a seat is per church and this
   * church has none for them yet. But one address is one login everywhere, so
   * their password already exists and must not be replaced by accident: the
   * dialog has to know that before it offers to make one.
   */
  hasLogin: boolean;
  /** The church whose door that existing login already opens, to name it plainly. */
  signsInAt: string | null;
};

export type PasswordChangeInput = {
  currentPassword: string;
  newPassword: string;
  /** Sign the person's other browsers out. On unless the caller says otherwise. */
  signOutOthers?: boolean | undefined;
  /** Where the change came from, for the audit trail and the email notice. */
  ip?: string | undefined;
  userAgent?: string | undefined;
};

export type PasswordChangeResult = {
  message: string;
  revokedSessionsCount: number;
  notified: boolean;
};

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Split a display name the way WorkOS stores it: first name, then the rest. */
function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? "";
  return { firstName, lastName: parts.slice(1).join(" ") || firstName };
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

/**
 * A role this church did not create, shared with it inside the organization.
 *
 * One church defines "Youth Officers" once and its sisters hand it out, instead
 * of every church retyping the same grants and drifting apart. Resolved through
 * the `roles` agreement subject, so a church that closed it hands out only its
 * own roles. The church's own role always wins a name clash, so one slug never
 * answers with two different sets of permissions.
 */
async function sharedRoleId(churchId: string, slug: string): Promise<string | undefined> {
  const scope = await readScope(churchId, "roles");
  const others = scope.churchIds.filter((id) => id !== churchId);
  if (!others.length) return undefined;
  const db = await getDb();
  const [row] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(inArray(roles.churchId, others), eq(roles.slug, slug)))
    .limit(1);
  return row?.id;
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
 * "Already has access" means a portal row that actually points at a sign-in
 * account. A row left behind by an invitation that never finished has no
 * identity, so the member is still offered here — and granting access adopts
 * that row instead of creating a second one for the same person.
 *
 * A member with no email on file still appears: the admin types one in the
 * dialog, and it is saved back to the CRM record.
 */
export async function listUnlinkedMembers(churchId: string, query = ""): Promise<UnlinkedMember[]> {
  const db = await getDb();
  // The roll a mother church works on is not only its own: it reads its daughters'
  // rolls too, so it must be able to see them here in order to give them portal
  // access. The churches come from the stored organization policy and relationship
  // rows, never from the request, so naming a church cannot widen the picker.
  const scope = await readScope(churchId, "membership");
  const scopeIds = scope.churchIds.length > 0 ? scope.churchIds : [churchId];
  const [memberRows, personRows] = await Promise.all([
    db
      .select()
      .from(churchMembers)
      .where(and(inArray(churchMembers.churchId, scopeIds), ne(churchMembers.status, "archived"))),
    db
      .select({ churchId: people.churchId, email: people.email, workosUserId: people.workosUserId })
      .from(people)
      // The open church is always read, even if a stored policy listed the
      // daughters alone, so a seat that already opens this church is never missed.
      .where(inArray(people.churchId, [...new Set([churchId, ...scopeIds])])),
  ]);
  // Only a row that points at an identity counts as linked. Counting a bare
  // email hid exactly the people who needed help: an invited row with no
  // identity made the member invisible here and refused a password over there.
  //
  // A seat is per church, so the question is never "does this address sign in
  // anywhere" but "does it already open THIS church".
  //
  // Keying the answer on the roll the member stands on hid the one person the
  // mother's picker exists for: a daughter's member who already signs in at her
  // own church was left out of the mother's list, so she could never be given a
  // seat at the mother's.
  const taken = new Set(
    personRows
      .filter((row) => (row.workosUserId ?? "").trim().length > 0)
      .map((row) => `${row.churchId}|${normalizeEmail(row.email)}`),
  );

  // The same question asked about everywhere else: does this address already
  // sign in at a sister church? A row at THIS church would have hidden the
  // member above, so anything left here is a login that lives elsewhere.
  //
  // It is not a reason to refuse them: the mother's seat is a new door on a
  // login that already exists. It is a reason to stop the dialog offering a
  // password that would quietly replace the one their own church handed them.
  const nameOfChurch = (id: string): string | null => {
    const index = scope.churchIds.indexOf(id);
    return index < 0 ? null : (scope.churchNames[index] ?? null);
  };
  const loginElsewhere = new Map<string, string>();
  for (const row of personRows) {
    const email = normalizeEmail(row.email);
    if (!email) continue;
    if ((row.workosUserId ?? "").trim().length === 0) continue;
    if (row.churchId === churchId) continue;
    if (!loginElsewhere.has(email)) loginElsewhere.set(email, row.churchId);
  }

  const needle = query.trim().toLowerCase();

  return memberRows
    .filter((member) => member.status !== "inactive")
    .filter((member) => {
      const email = (member.email ?? "").trim();
      // No email on file cannot be matched, so the member stays offerable.
      return !email || !taken.has(`${churchId}|${normalizeEmail(email)}`);
    })
    .filter((member) => {
      if (!needle) return true;
      const name = `${member.firstName} ${member.lastName}`.toLowerCase();
      return name.includes(needle) || member.permanentMemberNo.toLowerCase().includes(needle);
    })
    // The open church's own roll first, so the common case is never pushed down
    // by a daughter's people who happen to sort earlier by name.
    .sort((a, b) => {
      const own = Number(b.churchId === churchId) - Number(a.churchId === churchId);
      if (own) return own;
      const byName = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
      return byName || a.permanentMemberNo.localeCompare(b.permanentMemberNo);
    })
    .slice(0, 40)
    .map((member) => {
      const loginChurchId = loginElsewhere.get(normalizeEmail(member.email ?? "")) ?? null;
      return {
        id: member.id,
        permanentMemberNo: member.permanentMemberNo,
        fullName: `${member.firstName} ${member.lastName}`.trim(),
        email: member.email,
        phone: member.phone,
        status: member.status,
        churchId: member.churchId,
        churchName: churchTagFor(scope, member.churchId),
        fromDaughter: member.churchId !== churchId,
        hasLogin: Boolean(loginChurchId),
        signsInAt: loginChurchId ? nameOfChurch(loginChurchId) : null,
      };
    });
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

  // The member may stand on a daughter church's roll. A mother church owns
  // everything below it, so it grants access to those people too. The ownership
  // rule reads the stored relationship rows, never the request, so a caller
  // cannot claim a church by naming it.
  const [onRoll] = await db
    .select({ id: churchMembers.id, churchId: churchMembers.churchId })
    .from(churchMembers)
    .where(eq(churchMembers.id, input.memberId))
    .limit(1);
  if (!onRoll) throw new Error("That member is not on any roll.");

  const owned = await ownsRecordOf({
    viewerChurchId: churchId,
    recordChurchId: onRoll.churchId,
    viewerName: church.name,
  });
  if (!owned.owns) throw new Error(owned.reason);

  // The seat is filed at the church the operator is standing in, because a seat is
  // a door, not a membership claim: it says "this login may open this church".
  // The person's CRM row stays on the roll they actually stand on and is never
  // relabelled — the roll merge taught us what relabelling somebody's church costs.
  //
  // Filing the seat on the member's own roll instead refused the very grant the
  // mother's picker was built for: a daughter's member who already signs in at
  // her own church was reported as "already signs in" and given no seat here.
  const seatChurchId = churchId;
  const seatChurch = church;
  const grantedFromMother = onRoll.churchId !== churchId;

  // The member row is read on the roll they stand on, which a mother church may
  // reach even though the seat lands above it.
  const [member] = await db
    .select()
    .from(churchMembers)
    .where(and(eq(churchMembers.id, input.memberId), eq(churchMembers.churchId, onRoll.churchId)));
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
  // Resolved before any identity work: creating a sign-in account and then
  // refusing the role would leave an orphan login nobody can use.
  const roleRows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.churchId, seatChurchId), eq(roles.slug, roleSlug)))
    .limit(1);
  const roleId = roleRows[0]?.id ?? (await sharedRoleId(seatChurchId, roleSlug));
  // A seat with no role opens nothing, and the person signs in to an empty
  // portal — the "walang lumalabas" report. Refuse in a sentence instead of
  // writing a seat that grants no module at all.
  if (!roleId) throw new Error(unknownRoleMessage(roleSlug, seatChurch.name));

  const coworkers = await db.select().from(people).where(eq(people.churchId, seatChurchId));
  const sameEmail = coworkers.filter((row) => normalizeEmail(row.email) === email);
  const alreadySignsIn = sameEmail.find((row) => (row.workosUserId ?? "").trim().length > 0);
  if (alreadySignsIn) {
    throw new Error(
      `${alreadySignsIn.fullName} already signs in at ${church.name} with that email. Set their password instead of granting access again.`,
    );
  }
  // A portal row with no identity is an invitation that never finished: it is
  // finished here, so the person keeps one login and one row.
  const unfinished = sameEmail[0] ?? null;

  const found = await findWorkosStaff(email);
  if (!found.ok) throw new Error(found.error);
  const existing = found.data.data[0];

  // The registry is the platform's one answer to "does this address already
  // sign in?", and its unique index refuses a second claim. Asking it here is
  // what stops a church from minting a duplicate account for someone another
  // church already granted.
  const claim = await claimLoginForEmail(email, seatChurchId);
  if (!claim.ok) throw new Error(claim.refusal);

  let workosUserId: string;
  // A login that already exists is adopted, never re-passworded by default.
  //
  // The identity is global and the church is not: this person may already sign in
  // to another church with this address. Resetting the password here — which this
  // path used to do — changed the password their other church gave them, so a
  // member of two churches lost both logins the moment one church granted access.
  // Only a password the operator actually typed is applied; otherwise the identity
  // is reused exactly as it is and the slip says the password did not change.
  const passwordSet = !existing || Boolean(typed);
  // This grant replaced a password the person already used somewhere else.
  // Adding a seat silently is fine; replacing a password silently is not, so the
  // audit row carries it and the summary says it out loud.
  const passwordReplaced = Boolean(existing) && passwordSet;
  if (existing) {
    if (passwordSet) {
      const updated = await updateHeadlessWorkosPassword(existing.id, password);
      if (!updated.ok) throw new Error(updated.error);
    }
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

  // The address is now a real login: record the identity so every later church
  // links to it instead of inviting or creating again.
  await linkLoginIdentity({ email, workosUserId, churchId: seatChurchId });

  const personId = unfinished?.id ?? (await nextPersonId(seatChurchId, seatChurch.slug));
  const title = (input.title ?? member.title ?? "").trim() || null;
  const fullName = `${member.firstName} ${member.lastName}`.trim();

  await db.transaction(async (tx) => {
    if (unfinished) {
      await tx
        .update(people)
        .set({
          workosUserId,
          fullName,
          email,
          title,
          roleSlug,
          status: "active",
          phone: member.phone ?? unfinished.phone,
        })
        .where(eq(people.id, unfinished.id));
      // The seat the operator picked is the seat they get: a role left over
      // from the unfinished invitation would hand them modules nobody chose.
      await tx
        .delete(personRoleAssignments)
        .where(
          and(
            eq(personRoleAssignments.churchId, seatChurchId),
            eq(personRoleAssignments.personId, unfinished.id),
          ),
        );
    } else {
      await tx.insert(people).values({
        id: personId,
        churchId: seatChurchId,
        workosUserId,
        fullName,
        email,
        title,
        roleSlug,
        status: "active",
        phone: member.phone,
      });
    }
    // The role is guaranteed to exist above, so the assignment is what grants
    // the modules. Nothing is written without it.
    await tx
      .insert(personRoleAssignments)
      .values({ id: crypto.randomUUID(), churchId: seatChurchId, personId, roleId });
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
      churchId: seatChurchId,
      summary: `${grantedFromMother
        ? `Gave ${fullName} portal access (${roleSlug}) from CRM member ${member.permanentMemberNo} at ${seatChurch.name}, granted by ${church.name}`
        : `Gave ${fullName} portal access (${roleSlug}) from CRM member ${member.permanentMemberNo}`}${
        passwordReplaced ? ", and replaced the password they already used" : ""
      }`,
      beforeJson: JSON.stringify({ portalAccess: false }),
      afterJson: JSON.stringify({
        portalAccess: true,
        email,
        roleSlug,
        workosUserId,
        passwordReplaced,
      }),
    });
  });

  return {
    person: { id: personId, fullName, email, roleSlug, title },
    credentials: await withWelcomeEmail({
      churchName: seatChurch.name,
      loginUrl: loginUrlFor(seatChurch),
      email,
      password: passwordSet ? password : "",
      passwordSet,
      roleName: await roleName(seatChurchId, roleSlug),
      fullName,
    }),
  };
}

/**
 * Sets a new password for an existing portal person, from the admin side.
 *
 * A portal row with no `workosUserId` is an invitation that never finished, not
 * a person who must be sent somewhere else first: the identity is created here
 * with this password, or an existing identity for the same address is adopted,
 * and the row is linked. Turso only ever stores the link, never the password.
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

  const typed = (customPassword ?? "").trim();
  const problem = typed ? validatePassword(typed) : null;
  if (problem) throw new Error(problem);
  const password = typed || generateTempPassword();

  let workosUserId = (person.workosUserId ?? "").trim();
  if (!workosUserId) {
    const found = await findWorkosStaff(person.email);
    const existing = found.ok ? found.data.data[0] : undefined;
    if (existing?.id) {
      const reset = await updateHeadlessWorkosPassword(existing.id, password);
      if (!reset.ok) throw new Error(reset.error);
      workosUserId = existing.id;
    } else {
      const { firstName, lastName } = splitFullName(person.fullName);
      const created = await createHeadlessWorkosUser({
        email: person.email,
        password,
        firstName,
        lastName,
      });
      if (!created.ok) throw new Error(created.error);
      workosUserId = created.data.id;
    }

    await db
      .update(people)
      .set({ workosUserId, status: "active" })
      .where(eq(people.id, person.id));
    // The same person may also hold the admin row; pointing it at this identity
    // keeps the console and the portal agreeing on who is linked.
    const adminRows = await db
      .select()
      .from(churchAdmins)
      .where(eq(churchAdmins.churchId, churchId));
    const adminMatch = adminRows.find(
      (row) => normalizeEmail(row.email) === normalizeEmail(person.email),
    );
    if (adminMatch) {
      await db
        .update(churchAdmins)
        .set({ workosUserId, status: "active" })
        .where(eq(churchAdmins.id, adminMatch.id));
    }
  } else {
    const updated = await updateHeadlessWorkosPassword(workosUserId, password);
    if (!updated.ok) throw new Error(updated.error);
  }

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

  const slip: CredentialSlip = {
    churchName: church.name,
    loginUrl: loginUrlFor(church),
    email: person.email,
    password,
    // This path exists to set a password, so the slip always carries one.
    passwordSet: true,
    roleName: await roleName(churchId, person.roleSlug),
    fullName: person.fullName,
  };
  // The password was just generated: mail it, so the person learns it without
  // the admin having to paste a credential slip into a chat app.
  const sent = await sendGeneratedPasswordEmail({
    to: slip.email,
    churchName: slip.churchName,
    fullName: slip.fullName,
    password: slip.password,
    loginUrl: slip.loginUrl,
    generatedBy: actor,
  });
  // A mail outage must never undo a password WorkOS already accepted, so the
  // outcome is recorded rather than thrown.
  await writeAudit({
    action: "update",
    entity: "people",
    entityId: person.id,
    churchId,
    actor,
    summary: sent.ok
      ? `Emailed ${person.fullName} the new password`
      : `Could not email ${person.fullName} the new password`,
    before: { emailSent: "false" },
    after: {
      emailSent: sent.ok ? "true" : "false",
      reason: sent.ok ? "sent" : (sent.error ?? "unknown"),
    },
  }).catch(() => undefined);
  return slip;
}

/**
 * Appends the welcome mail to a freshly issued credential slip.
 *
 * Kept out of `provisionMemberAccess` so the write path stays readable: the
 * person row, the identity and the audit line are one transaction, and the mail
 * is a report about it that must never fail the grant.
 */
async function withWelcomeEmail(slip: CredentialSlip): Promise<CredentialSlip> {
  if (!slip.passwordSet || !slip.password) return slip;
  await sendPortalWelcomeEmail({
    to: slip.email,
    churchName: slip.churchName,
    fullName: slip.fullName,
    password: slip.password,
    loginUrl: slip.loginUrl,
    roleName: slip.roleName,
    passwordSet: slip.passwordSet,
  });
  return slip;
}

/**
 * A member changing their own password from `/settings`.
 *
 * The current password is verified against WorkOS before anything is written,
 * so possession of a session alone cannot overwrite the password and lock the
 * real owner out. Every other session of this person is revoked afterwards — a
 * stolen cookie should stop working the moment the password changes.
 *
 * Two older failure modes are handled here:
 * - The address is compared in lower case, because a CRM record saved as
 *   `Pastor@Church.org` must still authenticate.
 * - A person row with no `workosUserId` is healed by adopting the identity that
 *   already exists in WorkOS for that address. An identity is never created
 *   here: without an existing one there is nothing to check the current
 *   password against, and minting one would let a stolen session take over.
 */
export async function changeOwnPassword(
  input: PasswordChangeInput,
): Promise<PasswordChangeResult> {
  const identity = await requestIdentity();
  if (!identity.session) throw new Error("Sign in required.");

  const problem = validatePassword(input.newPassword);
  if (problem) throw new Error(problem);
  const current = input.currentPassword.trim();
  if (!current) throw new Error("Enter your current password.");

  // A platform operator has no church person row; their identity is the staff
  // account, and the password lives in WorkOS exactly the same way.
  const changing = identity.session.isPlatform
    ? await platformPasswordSubject()
    : {
        personId: identity.session.person.id,
        fullName: identity.session.person.fullName,
        email: identity.session.person.email,
        workosUserId: identity.session.person.workosUserId,
        churchId: identity.session.church.id,
      };

  const email = changing.email.trim().toLowerCase();
  if (!email) throw new Error("Your account has no email address on file. Ask a church admin to add one.");

  let workosUserId = (changing.workosUserId ?? "").trim();
  if (!workosUserId) {
    const adopted = await adoptWorkosIdentity(email);
    if (!adopted) {
      throw new Error(
        "This account has no sign-in identity yet. Ask a church admin to set one up.",
      );
    }
    workosUserId = adopted;
  }

  // Five wrong guesses per quarter hour. Without this the form is a free
  // oracle: a session could try the current password until it landed.
  const throttleKeys = await passwordAttemptKeys(changing.personId, input.ip ?? "");
  if (await passwordAttemptBlocked(throttleKeys)) {
    throw new Error("Too many attempts. Try again in 15 minutes.");
  }

  const verified = await authenticatePassword(email, current);
  if (!verified.ok) {
    // Only a wrong password counts; a missing field is not a guess.
    await recordPasswordFailure(throttleKeys).catch(() => undefined);
    throw new Error("That current password is not right.");
  }
  await clearPasswordFailures(throttleKeys).catch(() => undefined);

  const updated = await updateHeadlessWorkosPassword(workosUserId, input.newPassword.trim());
  if (!updated.ok) throw new Error(updated.error);

  const signOutOthers = input.signOutOthers !== false;
  const revokedSessionsCount = signOutOthers
    ? await revokeOtherSessions(workosUserId, identity.session.claims?.jti ?? null)
    : 0;

  const notified = await sendPasswordChangedNotice({
    to: email,
    fullName: changing.fullName,
    churchId: changing.churchId,
    revokedSessions: revokedSessionsCount,
    ip: input.ip ?? "",
    userAgent: input.userAgent ?? "",
  });

  await writeAudit({
    action: "update",
    entity: "people",
    entityId: changing.personId,
    churchId: changing.churchId,
    actor: changing.personId,
    summary: `${changing.fullName} changed their own portal password${
      revokedSessionsCount > 0 ? ` and signed out ${revokedSessionsCount} other device(s)` : ""
    }`,
    before: { passwordSource: "previous" },
    after: {
      passwordSource: "self-service",
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      revokedOtherSessions: String(revokedSessionsCount),
      notifiedVia: notified ? "resend" : "none",
    },
  }).catch(() => undefined);

  return {
    message: revokedSessionsCount
      ? `Password updated. ${revokedSessionsCount} other device(s) were signed out.`
      : "Password updated.",
    revokedSessionsCount,
    notified,
  };
}

/**
 * The identity an address really has in WorkOS, so a person row that lost its
 * link is repaired instead of blocking a legitimate password change.
 */
async function adoptWorkosIdentity(email: string): Promise<string | null> {
  const found = await findWorkosStaff(email.trim().toLowerCase());
  if (!found.ok) return null;
  const match = found.data.data.find(
    (user) => user.email.trim().toLowerCase() === email.trim().toLowerCase(),
  );
  if (!match) return null;

  const db = await getDb();
  await db
    .update(people)
    .set({ workosUserId: match.id })
    .where(eq(people.email, email.trim().toLowerCase()))
    .catch(() => undefined);
  return match.id;
}

/** The platform staff row behind a console session — no church person row. */
async function platformPasswordSubject() {
  let staff = null;
  try {
    staff = await getDevStaff(getCookie(devCookieName));
  } catch {
    /* Outside a request context there is no console session to read. */
  }
  if (!staff) throw new Error("Sign in required.");
  return {
    personId: staff.id,
    fullName: staff.fullName,
    email: staff.email,
    workosUserId: null as string | null,
    churchId: undefined as string | undefined,
  };
}

/**
 * Emails the member that their password changed. Never throws: a mail outage
 * must not undo a password that WorkOS already accepted.
 *
 * Exported because the self-service reset sends the same honest notice: a member
 * who reset a password from an emailed link still deserves to hear that it
 * happened, with the address and device it came from.
 */
export async function sendPasswordChangedNotice(params: {
  to: string;
  fullName: string;
  churchId: string | undefined;
  revokedSessions: number;
  ip: string;
  userAgent: string;
}): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const church = params.churchId ? await churchById(params.churchId) : null;
    const churchName = church?.name ?? "Christian Church Operation System";
    const base = (process.env["APP_ORIGIN"] ?? "https://coss.life")
      .trim()
      .replace(/^['"]|['"]$/g, "")
      .replace(/\/+$/, "");
    const body = {
      memberName: params.fullName,
      churchName,
      ipAddress: params.ip,
      userAgent: params.userAgent,
      timestamp: philippineTimestamp(new Date()),
      supportUrl: `${base}/support`,
      revokedSessions: params.revokedSessions,
    };
    const result = await sendTransactionalEmail({
      to: params.to,
      subject: passwordChangedSubject(churchName),
      html: buildPasswordChangedEmail(body),
      text: passwordChangedText(body),
      churchName,
    });
    return result.ok;
  } catch {
    return false;
  }
}

/** Keeps the session that changed the password, drops the rest of this person's. */
async function revokeOtherSessions(workosUserId: string, keepId: string | null): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ id: churchAuthSessions.id })
    .from(churchAuthSessions)
    .where(eq(churchAuthSessions.workosUserId, workosUserId));
  const doomed = rows.filter((row) => row.id !== keepId);
  for (const row of doomed)
    await db.delete(churchAuthSessions).where(eq(churchAuthSessions.id, row.id));
  return doomed.length;
}
