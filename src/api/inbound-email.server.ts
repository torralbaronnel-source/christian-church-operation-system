// Inbound mail: what happens to a message sent to the platform's own addresses.
//
// `support@coss.life` is a real request for help, so it is carried to the owner's
// inbox with the sender as the reply address. `noreply@coss.life` is the address
// the platform posts from; a reply there is answered with silence, exactly as
// that address promises — nothing is sent back and nothing is stored.
//
// Public by necessity: a mail provider has no session to present. Three things
// can prove a call is genuine, strongest first: the provider's own signature
// over the exact body, a shared secret in a header or the address, or — when
// neither is presented — the message answering for itself when read back from
// the provider with the platform's own key. That last one is what lets the
// address stay clean, with no password in it. A configured guard is never
// bypassed: a wrong key or a bad signature is refused outright, and an endpoint
// with no guard at all stays closed rather than becoming an open relay.

import { Hono } from "hono";
import {
  inboundDecision,
  inboundProof,
  inboundSecretMatches,
  isReceivingEvent,
  normalizeAddress,
  receivedEmailId,
  recipientList,
  SUPPORT_FORWARD_TARGET,
} from "@/lib/email-routing";
import { sendSupportForwardEmail } from "@/lib/credential-email.server";
import { fetchReceivedEmail } from "@/lib/email.server";
import { verifyWebhookSignature } from "@/lib/webhook-signature";

export const inboundEmailApi = new Hono();

type Envelope = {
  fromAddress: string;
  fromName: string;
  toAddresses: string[];
  subject: string;
  body: string;
};

/** Reads one address that arrives as a bare string or as `{ email, name }`. */
function addressOf(value: unknown): { address: string; name: string } {
  if (typeof value === "string") return { address: normalizeAddress(value), name: "" };
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const email = [record["email"], record["address"]].find(
      (candidate): candidate is string => typeof candidate === "string" && candidate.trim() !== "",
    );
    const name = typeof record["name"] === "string" ? record["name"] : "";
    return { address: email ? normalizeAddress(email) : "", name: name.trim() };
  }
  return { address: "", name: "" };
}

/** HTML-only mail still has words in it; this keeps the forward readable. */
function plainFromHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    // A tag between a word and its full stop would otherwise read "sign in .".
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Pulls the parts we act on out of whatever shape arrived.
 *
 * Resend wraps the message in `{ type, data }`, Cloudflare Email Routing posts
 * the fields at the top level, and both spell `to` differently, so one reader
 * handles the three shapes here instead of in the route.
 */
function readEnvelope(payload: unknown): Envelope {
  const outer = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const inner =
    outer["data"] && typeof outer["data"] === "object"
      ? (outer["data"] as Record<string, unknown>)
      : outer;

  const from = addressOf(inner["from"] ?? outer["from"]);
  const text = [inner["text"], inner["plain"], inner["body"]]
    .find((candidate): candidate is string => typeof candidate === "string" && candidate.trim() !== "")
    ?.trim();
  const html = [inner["html"], outer["html"]]
    .find((candidate): candidate is string => typeof candidate === "string" && candidate.trim() !== "")
    ?.trim();
  const subjectValue = [inner["subject"], outer["subject"]]
    .find((candidate): candidate is string => typeof candidate === "string")
    ?.trim();

  return {
    fromAddress: from.address,
    fromName: from.name,
    toAddresses: recipientList(inner["to"] ?? outer["to"] ?? inner["recipients"]),
    subject: subjectValue ?? "",
    body: text ?? (html ? plainFromHtml(html) : ""),
  };
}

/** The shared secret, from a header or the URL, because not every sender can set headers. */
function presentedSecret(c: { req: { header: (name: string) => string | undefined; url: string } }) {
  const header = c.req.header("x-ccos-inbound-secret") ?? c.req.header("x-webhook-secret") ?? "";
  if (header.trim()) return header;
  try {
    return new URL(c.req.url).searchParams.get("key") ?? "";
  } catch {
    return "";
  }
}

/**
 * What the owner sees when a message arrived but carried no readable words.
 *
 * Said plainly instead of leaving a blank forward: a support request must never
 * be silently lost because the provider kept the text somewhere else.
 */
const NO_READABLE_TEXT =
  "(This message arrived without readable text. Any photos or attachments are only in the mailbox, not in this forward.)";

inboundEmailApi.post("/inbound", async (c) => {
  const expected = (process.env["INBOUND_EMAIL_SECRET"] ?? "").trim();
  // The signing secret is named as it is in the mail provider's dashboard and in
  // the deployment secrets (`RESEND_WEBHOOK_SIGNING_SECRET`); the older short
  // name is still read so a deployment that used it keeps working.
  const signingSecret =
    (process.env["RESEND_WEBHOOK_SIGNING_SECRET"] ?? "").trim() ||
    (process.env["RESEND_WEBHOOK_SECRET"] ?? "").trim();
  const canLookUp = (process.env["RESEND_API_KEY"] ?? "").trim() !== "";
  const presented = presentedSecret(c);

  // The raw text, read before parsing: a signature covers the exact bytes that
  // were sent, so re-serialising the JSON would change them and fail every time.
  const raw = await c.req.text().catch(() => "");
  const signatureHeader = c.req.header("svix-signature") ?? c.req.header("resend-signature") ?? "";

  const proof = inboundProof({
    hasSigningSecret: signingSecret !== "",
    hasSignatureHeader: signatureHeader.trim() !== "",
    hasSharedSecret: expected !== "",
    presentedSecret: presented.trim() !== "",
    sharedSecretMatches: inboundSecretMatches(presented, expected),
    canLookUp,
  });
  if (proof === "unconfigured") {
    return c.json({ error: "Inbound email is not configured." }, 503);
  }
  if (proof === "refused") return c.json({ error: "Unauthorized." }, 401);
  if (proof === "signature") {
    const check = await verifyWebhookSignature({
      secret: signingSecret,
      id: c.req.header("svix-id") ?? "",
      timestamp: c.req.header("svix-timestamp") ?? "",
      signatureHeader,
      body: raw,
    });
    // A signature that does not match is never retried as a weaker proof.
    if (!check.ok) return c.json({ error: check.reason }, 401);
  }

  let payload: unknown = {};
  try {
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }
  // The same endpoint may be given every event the provider sends. A delivery
  // notice is not a message that arrived, so it is answered and dropped.
  if (!isReceivingEvent(payload)) {
    return c.json({ ok: true, action: "ignored" }, 200);
  }

  const envelope = readEnvelope(payload);
  if (envelope.toAddresses.length === 0) {
    return c.json({ error: "That message names no recipient." }, 400);
  }

  // A reply to `noreply@coss.life` gets nothing at all — no answer, no store.
  if (inboundDecision(envelope.toAddresses) === "ignore") {
    return c.json({ ok: true, action: "ignored" }, 200);
  }

  // A receiving webhook carries no body, so the words are read back from the
  // provider. Everything the notice did carry is kept; only the gaps are filled.
  let message = envelope;
  // Reading the message back is what proves an unsigned call: the id has to
  // answer in the platform's own provider account.
  let provedByLookup = false;
  if (!message.body.trim()) {
    const messageId = receivedEmailId(payload);
    if (messageId) {
      const fetched = await fetchReceivedEmail(messageId);
      if (!fetched.ok) {
        if (proof === "provider-lookup") {
          return c.json({ error: "Could not confirm that this call came from the provider." }, 401);
        }
        return c.json({ error: fetched.error || "Could not read that message." }, 502);
      }
      provedByLookup = true;
      const sender = addressOf(fetched.from);
      message = {
        fromAddress: message.fromAddress || sender.address,
        fromName: message.fromName || sender.name,
        toAddresses: message.toAddresses.length ? message.toAddresses : fetched.to,
        subject: message.subject || fetched.subject,
        body:
          message.body ||
          fetched.text.trim() ||
          (fetched.html ? plainFromHtml(fetched.html) : ""),
      };
    }
  }

  // Nothing was presented to prove this call, and no message answered either:
  // there is no evidence at all that it came from the provider.
  if (proof === "provider-lookup" && !provedByLookup) {
    return c.json({ error: "Could not confirm that this call came from the provider." }, 401);
  }

  if (!message.fromAddress) {
    return c.json({ error: "That message names no sender, so it cannot be answered." }, 400);
  }

  const sent = await sendSupportForwardEmail({
    fromName: message.fromName,
    fromAddress: message.fromAddress,
    toAddresses: message.toAddresses,
    subject: message.subject,
    body: message.body.trim() || NO_READABLE_TEXT,
    forwardTo: SUPPORT_FORWARD_TARGET,
  });
  if (!sent.ok) {
    return c.json({ error: sent.error ?? "Could not forward that message." }, 502);
  }
  return c.json({ ok: true, action: "forwarded" }, 200);
});
