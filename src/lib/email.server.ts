// Server-only transactional email, sent from the Cloudflare Worker.
//
// Plain `fetch` to Resend's REST API instead of their Node SDK: the SDK brings
// Node built-ins that the Worker runtime does not have, and one POST is small.
// Nothing here throws — a password change must succeed even when the mail
// service is down, so every failure comes back as `{ ok: false }` and the caller
// records it in the audit trail.

const RESEND_API = "https://api.resend.com/emails";

function env(name: string): string {
  const raw = process.env[name];
  return (raw ?? "").trim().replace(/"/g, "").replace(/'/g, "");
}

/** True when the API can send mail; a missing key is reported, never guessed. */
export function emailConfigured(): boolean {
  return env("RESEND_API_KEY") !== "";
}

/**
 * The sender. `RESEND_FROM_EMAIL` wins so each church deployment can use its own
 * verified domain; the platform default keeps the sender on `coss.life`.
 */
function fromAddress(): string {
  return env("RESEND_FROM_EMAIL") || "security@coss.life";
}

export type EmailPayload = {
  to: string;
  subject: string;
  html: string;
  text?: string | undefined;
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

  const body: Record<string, unknown> = {
    from: `COSS Security <${fromAddress()}>`,
    to: [to],
    subject: payload.subject,
    html: payload.html,
  };
  if (payload.text) body["text"] = payload.text;
  if (payload.replyTo) body["reply_to"] = payload.replyTo;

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
