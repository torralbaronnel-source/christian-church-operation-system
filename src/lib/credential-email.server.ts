// Sends the credential mails, and never gets in the way of the change that
// caused them.
//
// A password that WorkOS already accepted must stand even when Resend is down,
// so every function here returns an outcome instead of throwing, and the caller
// writes it to the audit trail.
//
// These go out through `sendTransactionalEmail` rather than the notification
// service on purpose: the notification service records every job in Turso, and a
// temporary password written to that table would outlive the message and be
// readable from the console. Credentials are sent once and not stored.

import {
  buildGeneratedPasswordEmail,
  buildPortalWelcomeEmail,
  buildSupportForwardEmail,
  generatedPasswordSubject,
  generatedPasswordText,
  portalWelcomeSubject,
  portalWelcomeText,
  supportForwardText,
} from "./email-templates";
import { emailConfigured, sendTransactionalEmail } from "./email.server";
import { forwardedSubject, recipientList } from "./email-routing";
import { PLATFORM_SUPPORT_EMAIL } from "./support-contact";

export type SendOutcome = { ok: boolean; error?: string };

const NOT_CONFIGURED: SendOutcome = {
  ok: false,
  error: "Email is not configured (RESEND_API_KEY is missing).",
};

/** The platform's own address for a mail that is not about one church. */
const PLATFORM_NAME = "Christian Church Operation System";

/**
 * The welcome a person gets the moment their portal login exists.
 *
 * Only sent when a password was actually set: an adopted identity keeps the
 * password its other church gave it, and mailing a "temporary password" that was
 * never applied would lock somebody out of both churches at once.
 */
export async function sendPortalWelcomeEmail(params: {
  to: string;
  churchName: string;
  fullName: string;
  password: string;
  loginUrl: string;
  roleName: string;
  passwordSet: boolean;
}): Promise<SendOutcome> {
  if (!params.passwordSet || !params.password) {
    return { ok: false, error: "No password was set, so there is nothing to send." };
  }
  if (!emailConfigured()) return NOT_CONFIGURED;
  try {
    const shared = {
      churchName: params.churchName,
      fullName: params.fullName,
      email: params.to.trim().toLowerCase(),
      password: params.password,
      loginUrl: params.loginUrl,
      roleName: params.roleName,
      supportEmail: PLATFORM_SUPPORT_EMAIL,
    };
    const result = await sendTransactionalEmail({
      to: params.to,
      subject: portalWelcomeSubject(params.churchName),
      html: buildPortalWelcomeEmail(shared),
      text: portalWelcomeText(shared),
      churchName: params.churchName,
    });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Could not build the welcome message." };
  }
}

/**
 * The mail that carries a password an administrator generated.
 *
 * Same delivery rule as the welcome: it exists to hand over a password, so it is
 * sent once and never recorded in the notification ledger.
 */
export async function sendGeneratedPasswordEmail(params: {
  to: string;
  churchName: string;
  fullName: string;
  password: string;
  loginUrl: string;
  generatedBy: string;
}): Promise<SendOutcome> {
  if (!params.password) return { ok: false, error: "There is no password to send." };
  if (!emailConfigured()) return NOT_CONFIGURED;
  try {
    const shared = {
      churchName: params.churchName,
      fullName: params.fullName,
      email: params.to.trim().toLowerCase(),
      password: params.password,
      loginUrl: params.loginUrl,
      generatedBy: params.generatedBy,
      timestamp: philippineNow(),
      supportEmail: PLATFORM_SUPPORT_EMAIL,
    };
    const result = await sendTransactionalEmail({
      to: params.to,
      subject: generatedPasswordSubject(params.churchName),
      html: buildGeneratedPasswordEmail(shared),
      text: generatedPasswordText(shared),
      churchName: params.churchName,
    });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Could not build the password message." };
  }
}

/**
 * Carries one inbound support message to the owner's inbox.
 *
 * `replyTo` is the person who wrote in, so pressing reply in that inbox answers
 * them and not the platform's own no-reply address.
 */
export async function sendSupportForwardEmail(params: {
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  subject: string;
  body: string;
  forwardTo: string;
}): Promise<SendOutcome> {
  if (!emailConfigured()) return NOT_CONFIGURED;
  const to = params.forwardTo.trim();
  if (!to) return { ok: false, error: "There is no address to forward support mail to." };
  try {
    const shared = {
      fromName: params.fromName,
      fromAddress: params.fromAddress,
      toAddresses: params.toAddresses,
      subject: params.subject,
      receivedAt: philippineNow(),
      body: params.body,
    };
    const result = await sendTransactionalEmail({
      to,
      subject: forwardedSubject(params.subject),
      html: buildSupportForwardEmail(shared),
      text: supportForwardText(shared),
      churchName: PLATFORM_NAME,
      // Answering from that inbox must reach the person who wrote in.
      replyTo: params.fromAddress,
    });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Could not build the forwarded message." };
  }
}

/** Philippine time, matching every other timestamp the platform sends. */
function philippineNow(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const at = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${at("year")}-${at("month")}-${at("day")} ${at("hour")}:${at("minute")} PHT`;
}
