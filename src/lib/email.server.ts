// Server-only transactional email, sent from the Cloudflare Worker.
//
// Plain `fetch` to Resend's REST API instead of their Node SDK: the SDK brings
// Node built-ins that the Worker runtime does not have, and one POST is small.
// Nothing here throws — a password change must succeed even when the mail
// service is down, so every failure comes back as `{ ok: false }` and the caller
// records it in the audit trail.

import { PLATFORM_SUPPORT_EMAIL } from "./support-contact";
import { recipientList } from "./email-routing";

const RESEND_API = "https://api.resend.com/emails";

function env(name: string): string {
  const raw = process.env[name];
  return (raw ?? "").trim().replace(/"/g, "").replace(/'/g, "");
}

/** True when the API can send mail; a missing key is reported, never guessed. */
export function emailConfigured(): boolean {
  return env("RESEND_API_KEY") !== "";
}

/** Where replies go when a church has no address of its own to offer. */
export const PLATFORM_SUPPORT_ADDRESS = PLATFORM_SUPPORT_EMAIL;

/**
 * The sending address. `RESEND_FROM_EMAIL` wins so each church deployment can
 * use its own verified domain; the platform default keeps the sender on
 * `coss.life`.
 *
 * `noreply` on purpose: nobody reads a `security@` mailbox, so a member who hits
 * reply would write into a void. The reply-to below catches those replies
 * instead.
 */
function fromAddress(): string {
  return env("RESEND_FROM_EMAIL") || "noreply@coss.life";
}

/**
 * Who the mail appears to come from.
 *
 * One verified sending domain covers every church, so the church's own name
 * goes on the envelope — one DNS setup for the whole platform, and each church
 * still looks like itself in the inbox. Replies go to a real inbox: the church's
 * own address when it has one, platform support otherwise.
 */
export function sendingIdentity(params: {
  churchName?: string | undefined;
  replyTo?: string | undefined;
}): { from: string; replyTo: string } {
  // A display name may not carry line breaks or angle brackets, or a member's
  // inbox would show a forged address instead of the church's name.
  const name = (params.churchName ?? "").trim().replace(/[\r\n<>]/g, "");
  const reply = (params.replyTo ?? "").trim();
  return {
    from: `${name || "COSS"} <${fromAddress()}>`,
    replyTo: reply || PLATFORM_SUPPORT_ADDRESS,
  };
}

export type EmailPayload = {
  to: string;
  subject: string;
  html: string;
  text?: string | undefined;
  /** The church whose name goes on the envelope. */
  churchName?: string | undefined;
  replyTo?: string | undefined;
};

export type EmailResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

export async function sendTransactionalEmail(payload: EmailPayload): Promise<EmailResult> {
  const apiKey = env("RESEND_API_KEY");
  if (!apiKey) {
    return { ok: false, error: "Email is not configured (RESEND_API_KEY is missing)." };
  }
  const to = payload.to.trim();
  if (!to) return { ok: false, error: "There is no email address to send to." };

  const identity = sendingIdentity({
    churchName: payload.churchName,
    replyTo: payload.replyTo,
  });
  const body: Record<string, unknown> = {
    from: identity.from,
    to: [to],
    subject: payload.subject,
    html: payload.html,
    reply_to: identity.replyTo,
  };
  if (payload.text) body["text"] = payload.text;

  try {
    const response = await fetch(RESEND_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      // Resend reports the reason as `message`; fall back to the status so the
      // audit trail always has something to say.
      let reason = `Resend returned ${response.status}.`;
      try {
        const parsed = JSON.parse(raw) as { message?: string };
        if (parsed.message) reason = parsed.message;
      } catch {
        /* keep the status-only reason */
      }
      return { ok: false, error: reason };
    }

    let id = "";
    try {
      id = (JSON.parse(raw) as { id?: string }).id ?? "";
    } catch {
      /* an accepted send without an id is still a send */
    }
    return { ok: true, id };
  } catch {
    return { ok: false, error: "Could not reach the mail service." };
  }
}

const RESEND_RECEIVING_API = "https://api.resend.com/emails/receiving";

export type ReceivedEmail =
  | { ok: true; text: string; html: string; subject: string; from: string; to: string[] }
  | { ok: false; error: string };

/**
 * The body of a message that already arrived.
 *
 * A receiving webhook is metadata only — the words are kept by Resend and read
 * back through this call. Without it a supported mailbox would forward an empty
 * envelope, which looks exactly like spam and is worse than no forward at all.
 */
export async function fetchReceivedEmail(id: string): Promise<ReceivedEmail> {
  const apiKey = env("RESEND_API_KEY");
  if (!apiKey) {
    return { ok: false, error: "Email is not configured (RESEND_API_KEY is missing)." };
  }
  const messageId = id.trim();
  if (!messageId) return { ok: false, error: "There is no message to fetch." };

  try {
    // `html_format=cid` keeps an inline photo as a reference instead of base64,
    // so a picture-heavy message does not arrive as a multi-megabyte string.
    const url = `${RESEND_RECEIVING_API}/${encodeURIComponent(messageId)}?html_format=cid`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      let reason = `The mail service returned ${response.status}.`;
      try {
        const parsed = JSON.parse(raw) as { message?: string };
        if (parsed.message) reason = parsed.message;
      } catch {
        /* keep the status-only reason */
      }
      return { ok: false, error: reason };
    }

    const parsed = JSON.parse(raw) as {
      text?: unknown;
      html?: unknown;
      subject?: unknown;
      from?: unknown;
      to?: unknown;
    };
    const asText = (value: unknown) => (typeof value === "string" ? value : "");
    return {
      ok: true,
      text: asText(parsed.text),
      html: asText(parsed.html),
      subject: asText(parsed.subject),
      from: asText(parsed.from),
      to: recipientList(parsed.to),
    };
  } catch {
    return { ok: false, error: "Could not reach the mail service." };
  }
}
