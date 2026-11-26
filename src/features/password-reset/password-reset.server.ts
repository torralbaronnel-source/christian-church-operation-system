// Server-only work for the self-service "forgot password" flow.
//
// The shape of it:
//   1. A member asks for a link from the sign-in screen.
//   2. A random token is stored as a SHA-256 hash and mailed as a link.
//   3. Opening the link lets them set one new password, once, within 15 minutes.
//
// Two rules drive every decision here:
// - The request form never says whether an address belongs to an account. Its
//   answer is identical either way, so the form cannot be used to fish for who
//   works at a church.
// - Nothing is thrown for an expected failure. The auth API answers a thrown
//   error with a 503, which would tell a stranger that something exists to fail.
//   Each function returns the status the route should send instead.

import { and, eq, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchAuthSessions, churches, passwordResetTokens, people } from "@/lib/schema";
import { churchClosedMessage, type ChurchStatus } from "@/lib/church-directory";
import {
  createHeadlessWorkosUser,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
} from "@/lib/workos.server";
import { emailConfigured, sendTransactionalEmail } from "@/lib/email.server";
import { linkLoginIdentity } from "@/lib/login-identity.server";
import {
  buildPasswordResetEmail,
  passwordResetSubject,
  passwordResetText,
  philippineTimestamp,
} from "@/lib/email-templates";
import {
  attemptBlocked,
  attemptKeys,
  clearAttempts,
  recordAttempt,
} from "@/lib/password-throttle.server";
import { validatePassword } from "@/features/access-provisioning/credential-directory";
import { sendPasswordChangedNotice } from "@/features/access-provisioning/provisioning.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  RESET_REQUEST_LIMIT,
  RESET_TOKEN_TTL_MINUTES,
  RESET_TOKEN_TTL_SECONDS,
  resetLinkProblem,
  resetRequestAcknowledgement,
  tokenLooksLikeReset,
  resetLinkFor,
} from "./password-reset-directory";

/** A status and a body: the route sends both, so no error reaches the 503 handler. */
export type ResetAnswer = {
  status: 200 | 400 | 403 | 429 | 503;
  body: {
    ok?: boolean;
    error?: string;
    message?: string;
    revokedSessionsCount?: number;
    notified?: boolean;
  };
};

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** 32 random bytes as 64 hex characters: 256 bits, and easy to compare by eye. */
function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Where the app lives, so an emailed link points at the page and not the API. */
function appBaseUrl(): string {
  const raw = (process.env["APP_ORIGIN"] ?? "https://coss.life").trim();
  return raw.replace(/^['"]|['"]$/g, "").replace(/\/+$/, "");
}

/**
 * Step 1: somebody asks for a reset link.
 *
 * Always answers with the same sentence. When the address really does belong to
 * an active person at an active church, a fresh token is minted (the previous
 * unused one is dropped) and the link is mailed.
 */
export async function requestPasswordReset(input: {
  churchId: string;
  email: string;
  ip: string;
  userAgent: string;
}): Promise<ResetAnswer> {
  const email = input.email.trim().toLowerCase();
  if (!email) return { status: 400, body: { error: "Enter your email address." } };

  const db = await getDb();
  const [church] = await db
    .select({ id: churches.id, slug: churches.slug, name: churches.name, status: churches.status })
    .from(churches)
    .where(eq(churches.id, input.churchId));

  // A church that does not exist gets the same answer as one that does. A
  // suspended church says so, because that is not a secret and the sign-in screen
  // already tells them.
  if (!church) return { status: 200, body: { ok: true, message: resetRequestAcknowledgement() } };
  const closed = churchClosedMessage(church.status as ChurchStatus);
  if (closed) return { status: 403, body: { error: closed } };

  // Three links per quarter hour, per address and per email. Every request sends
  // a real message, so an unthrottled form is a way to flood an inbox.
  const keys = await attemptKeys("reset-request", [`${church.id}|${email}`, `ip|${input.ip}`]);
  if (await attemptBlocked(keys, RESET_REQUEST_LIMIT)) {
    return { status: 429, body: { error: "Too many reset requests. Try again in 15 minutes." } };
  }
  await recordAttempt(keys, church.id).catch(() => undefined);

  const [person] = await db
    .select({ id: people.id, fullName: people.fullName, email: people.email })
    .from(people)
    .where(
      and(
        eq(people.churchId, church.id),
        eq(people.status, "active"),
        // Trimmed and lower-cased both sides: a CRM row saved as
        // `Pastor@Church.org` must still receive its own reset link.
        sql`lower(trim(${people.email})) = ${email}`,
      ),
    );

  if (!person) return { status: 200, body: { ok: true, message: resetRequestAcknowledgement() } };

  const token = randomToken();
  const now = Math.floor(Date.now() / 1000);
  // One live link per person: asking again must not leave two working links in
  // two inboxes.
  await db
    .delete(passwordResetTokens)
    .where(and(eq(passwordResetTokens.personId, person.id), isNull(passwordResetTokens.usedAt)));
  await db.insert(passwordResetTokens).values({
    // The Worker runtime supplies `crypto.randomUUID`; `node:crypto` is excluded
    // from the bundle on purpose, so this must stay the global.
    id: `prt_${crypto.randomUUID()}`,
    churchId: church.id,
    personId: person.id,
    tokenHash: await digest(token),
    expiresAt: now + RESET_TOKEN_TTL_SECONDS,
    ipAddress: input.ip || null,
    userAgent: input.userAgent || null,
    createdAt: now,
  });

  if (emailConfigured()) {
    const body = {
      memberName: person.fullName,
      churchName: church.name,
      resetUrl: resetLinkFor(appBaseUrl(), church.slug, token),
      expiresMinutes: RESET_TOKEN_TTL_MINUTES,
      ipAddress: input.ip,
      timestamp: philippineTimestamp(new Date()),
    };
    await sendTransactionalEmail({
      to: person.email,
      subject: passwordResetSubject(church.name),
      html: buildPasswordResetEmail(body),
      text: passwordResetText(body),
      churchName: church.name,
    }).catch(() => ({ ok: false as const }));
  }

  await writeAudit({
    action: "create",
    entity: "people",
    entityId: person.id,
    churchId: church.id,
    actor: person.id,
    summary: `${person.fullName} asked for a password reset link`,
    after: { passwordReset: "link-sent", ip: input.ip || null },
  }).catch(() => undefined);

  return { status: 200, body: { ok: true, message: resetRequestAcknowledgement() } };
}

/**
 * Step 2: the link is opened and a new password is set.
 *
 * The token is checked before anything is written — right hash, not used, not
 * expired — and then burned. Every signed-in device of that person is dropped,
 * because a member who needed a reset link has no reason to trust a cookie that
 * was already sitting in a browser.
 *
 * A person row with no WorkOS identity is healed here: the existing identity for
 * that address is adopted, and if there is none, one is created with this new
 * password. Creating it is safe *now* and not before, because the emailed token
 * is proof the person owns the address.
 */
export async function resetForgottenPassword(input: {
  token: string;
  newPassword: string;
  ip: string;
  userAgent: string;
}): Promise<ResetAnswer> {
  const token = input.token.trim().toLowerCase();
  if (!tokenLooksLikeReset(token)) return { status: 400, body: { error: resetLinkProblem() } };

  const ruleProblem = validatePassword(input.newPassword);
  if (ruleProblem) return { status: 400, body: { error: ruleProblem } };
  const password = input.newPassword.trim();

  const keys = await attemptKeys("reset-redeem", [`ip|${input.ip}`, `token|${token}`]);
  if (await attemptBlocked(keys)) {
    return { status: 429, body: { error: "Too many attempts. Try again in 15 minutes." } };
  }

  const db = await getDb();
  const now = Math.floor(Date.now() / 1000);
  const [row] = await db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, await digest(token)));

  if (!row || row.usedAt !== null || row.expiresAt <= now) {
    await recordAttempt(keys, row?.churchId ?? null).catch(() => undefined);
    return { status: 400, body: { error: resetLinkProblem() } };
  }

  const [church] = await db
    .select({ id: churches.id, name: churches.name, status: churches.status })
    .from(churches)
    .where(eq(churches.id, row.churchId));
  if (!church) return { status: 400, body: { error: resetLinkProblem() } };
  const closed = churchClosedMessage(church.status as ChurchStatus);
  if (closed) return { status: 403, body: { error: closed } };

  const [person] = await db
    .select({
      id: people.id,
      fullName: people.fullName,
      email: people.email,
      status: people.status,
      workosUserId: people.workosUserId,
    })
    .from(people)
    .where(and(eq(people.id, row.personId), eq(people.churchId, church.id)));
  if (!person || person.status !== "active") {
    return { status: 400, body: { error: resetLinkProblem() } };
  }

  const email = person.email.trim().toLowerCase();
  if (!email) return { status: 400, body: { error: resetLinkProblem() } };

  let workosUserId = (person.workosUserId ?? "").trim();
  let created = false;
  if (!workosUserId) {
    const found = await findWorkosStaff(email);
    const match = found.ok
      ? found.data.data.find((user) => user.email.trim().toLowerCase() === email)
      : undefined;
    if (match) workosUserId = match.id;
  }
  if (!workosUserId) {
    const [first, ...rest] = person.fullName.trim().split(/\s+/);
    const made = await createHeadlessWorkosUser({
      email,
      password,
      firstName: first || "Member",
      lastName: rest.join(" ") || "Account",
    });
    if (!made.ok) {
      return {
        status: 503,
        body: { error: "Your password could not be saved just now. Open the link again in a moment." },
      };
    }
    workosUserId = made.data.id;
    created = true;
  }

  // Setting a password either adopts an existing login or finishes one that was
  // never created, and in both cases the address now resolves to this identity.
  // Recording it is what stops a later church from minting a second account.
  await linkLoginIdentity({ email, workosUserId, churchId: church.id });
  if (!created) {
    const updated = await updateHeadlessWorkosPassword(workosUserId, password);
    if (!updated.ok) {
      return {
        status: 503,
        body: { error: "Your password could not be saved just now. Open the link again in a moment." },
      };
    }
  }

  await db
    .update(people)
    .set({ workosUserId })
    .where(and(eq(people.id, person.id), eq(people.churchId, church.id)))
    .catch(() => undefined);

  // Burn the token, then drop any other live link this person holds.
  await db.update(passwordResetTokens).set({ usedAt: now }).where(eq(passwordResetTokens.id, row.id));
  await db
    .delete(passwordResetTokens)
    .where(and(eq(passwordResetTokens.personId, person.id), isNull(passwordResetTokens.usedAt)));

  // Every device, deliberately: this flow exists because the owner lost control
  // of the password, so nothing already signed in stays trusted.
  const sessions = await db
    .select({ id: churchAuthSessions.id })
    .from(churchAuthSessions)
    .where(
      or(
        eq(churchAuthSessions.workosUserId, workosUserId),
        eq(churchAuthSessions.personId, person.id),
      ),
    );
  for (const session of sessions) {
    await db.delete(churchAuthSessions).where(eq(churchAuthSessions.id, session.id));
  }
  await clearAttempts(keys).catch(() => undefined);

  const notified = await sendPasswordChangedNotice({
    to: person.email,
    fullName: person.fullName,
    churchId: church.id,
    revokedSessions: sessions.length,
    ip: input.ip,
    userAgent: input.userAgent,
  });

  await writeAudit({
    action: "update",
    entity: "people",
    entityId: person.id,
    churchId: church.id,
    actor: person.id,
    summary: `${person.fullName} reset their portal password from an email link${
      sessions.length > 0 ? ` and signed out ${sessions.length} device(s)` : ""
    }`,
    before: { passwordSource: "previous" },
    after: {
      passwordSource: "email-reset",
      ip: input.ip || null,
      userAgent: input.userAgent || null,
      revokedOtherSessions: String(sessions.length),
      notifiedVia: notified ? "resend" : "none",
    },
  }).catch(() => undefined);

  return {
    status: 200,
    body: {
      ok: true,
      message:
        sessions.length > 0
          ? `Password updated. ${sessions.length} signed-in device(s) were signed out.`
          : "Password updated. You can sign in now.",
      revokedSessionsCount: sessions.length,
      notified,
    },
  };
}
