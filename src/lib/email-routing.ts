// What the platform does with mail that arrives at its own addresses.
//
// Pure module: no network, no database, so the decision can be tested on its own
// and the console can read the same rules the endpoint applies.
//
// Two mailboxes, two very different answers:
// - `noreply@coss.life` is the sender on everything the platform posts. A reply
//   there is a person talking to a robot, and answering it would send mail back
//   to somebody who never asked for a conversation. Nothing happens.
// - `support@coss.life` is a real request for help, so it is carried to the
//   owner's own inbox instead of sitting unread in a mailbox nobody opens.

import { PLATFORM_SUPPORT_EMAIL } from "./support-contact";

/**
 * Where support mail is carried to. One address, named once: changing the
 * destination is a one-line change, and no screen or test invents its own.
 */
export const SUPPORT_FORWARD_TARGET = "torralba.ronnel@gmail.com";

/**
 * The addresses that must never start a conversation. `noreply` and its two
 * usual spellings are listed because a mail client autocompletes whichever one
 * the sender's last message used.
 */
export const NO_REPLY_ADDRESSES = [
  "noreply@coss.life",
  "no-reply@coss.life",
  "do-not-reply@coss.life",
] as const;

/** The mailbox that is genuinely read: the platform support address. */
export const SUPPORT_MAILBOX = PLATFORM_SUPPORT_EMAIL;

/** What to do with one arriving message. */
export type InboundDecision = "forward" | "ignore";

/**
 * `Pastor <Ana@Church.org>` → `ana@church.org`.
 *
 * Inbound mail arrives in every shape a mail server can produce — a display
 * name, angle brackets, capitals, a trailing space — and comparing those raw
 * would quietly miss `Noreply@COSS.life`.
 */
export function normalizeAddress(value: string): string {
  const withoutName = value.replace(/^[^<]*</, "").replace(/>.*$/, "");
  return (withoutName || value).trim().toLowerCase().replace(/^mailto:/, "");
}

/**
 * Every address a message was sent to.
 *
 * Resend and Cloudflare pass this as a string, a list of strings, or a list of
 * `{ email, name }` objects depending on version, so all three shapes are read
 * here rather than in the endpoint.
 */
export function recipientList(value: unknown): string[] {
  const one = (entry: unknown): string => {
    if (typeof entry === "string") return normalizeAddress(entry);
    if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      for (const key of ["email", "address", "value"]) {
        const found = record[key];
        if (typeof found === "string" && found.trim()) return normalizeAddress(found);
      }
    }
    return "";
  };

  const list = Array.isArray(value) ? value : [value];
  return list.map(one).filter((address) => address !== "");
}

/** The event body, whether it was wrapped in `{ type, data }` or posted flat. */
function eventRecord(payload: unknown): { outer: Record<string, unknown>; inner: Record<string, unknown> } {
  const outer = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const inner =
    outer["data"] && typeof outer["data"] === "object"
      ? (outer["data"] as Record<string, unknown>)
      : outer;
  return { outer, inner };
}

/**
 * True when this notice is about a message that arrived.
 *
 * A mail provider posts every kind of event to one endpoint, and the sending
 * events carry an `email_id` of their own. Looking one of those up would fetch a
 * message the platform sent, so anything that names its own type and is not
 * `email.received` is answered and dropped. A sender that posts the whole
 * message names no type, and its words are already in the body.
 */
export function isReceivingEvent(payload: unknown): boolean {
  const type = eventRecord(payload).outer["type"];
  if (typeof type !== "string" || !type.trim()) return true;
  return type.trim().toLowerCase() === "email.received";
}

/**
 * The id of the arrived message, or "" when the notice does not carry one.
 *
 * Resend's `email.received` webhook is metadata only: it names the message so
 * the body and headers can be fetched separately. A sender that posts the whole
 * message needs no lookup, and the empty answer is what says so.
 */
export function receivedEmailId(payload: unknown): string {
  const { outer, inner } = eventRecord(payload);
  // `email_id` first: `id` on some payloads is the event's own id, not the message's.
  for (const source of [inner, outer]) {
    for (const key of ["email_id", "emailId"]) {
      const found = source[key];
      if (typeof found === "string" && found.trim()) return found.trim();
    }
  }
  return "";
}

/**
 * What happens to a message sent to these addresses.
 *
 * Support wins when both are present: a person who addressed support asked for
 * help, and forwarding their words is the answer they expect. A reply that went
 * only to `noreply` is dropped, and an address the platform does not know is
 * dropped too — this endpoint forwards one mailbox, not an open relay.
 */
export function inboundDecision(recipients: string[]): InboundDecision {
  const addresses = recipients.map(normalizeAddress).filter((address) => address !== "");
  const blocklist: readonly string[] = NO_REPLY_ADDRESSES;
  if (addresses.some((address) => normalizeAddress(SUPPORT_MAILBOX) === address)) return "forward";
  if (addresses.some((address) => blocklist.includes(address))) return "ignore";
  return "ignore";
}

/**
 * The subject line the owner sees in his own inbox.
 *
 * The bracket is what makes a whole mailbox scannable: support mail sits
 * together, and the original subject is never rewritten, so replying with the
 * same subject still threads in the sender's client.
 */
export function forwardedSubject(subject: string): string {
  const clean = (subject || "(no subject)").replace(/[\r\n]+/g, " ").trim();
  return `[CCOS support] ${clean || "(no subject)"}`;
}

/**
 * A shared secret compared without leaking how much of it matched.
 *
 * The endpoint forwards mail, so an unauthenticated caller would turn it into a
 * spam relay. The comparison walks every character either way instead of
 * stopping at the first wrong one.
 */
export function inboundSecretMatches(provided: string, expected: string): boolean {
  const want = expected.trim();
  if (!want) return false;
  const got = provided.trim();
  // Length is compared, but not returned early in a way that reveals it: an
  // empty attempt is refused outright, and everything else walks the longer of
  // the two strings.
  if (!got) return false;
  const length = Math.max(got.length, want.length);
  let difference = got.length === want.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    difference |= (got.charCodeAt(index) || 0) ^ (want.charCodeAt(index) || 0);
  }
  return difference === 0;
}

/**
 * How a call to the inbound address proved it is genuine.
 *
 * Three proofs are accepted, strongest first:
 * - `signature`: the provider signed the exact bytes it sent. Nothing has to be
 *   added to the address, and a signature that does not match is refused — it is
 *   never quietly downgraded to a weaker proof.
 * - `shared-secret`: the caller presented the key that was configured for it, in
 *   a header or in the address. A wrong key is refused outright.
 * - `provider-lookup`: nothing was presented, so the only evidence left is the
 *   message itself. The endpoint asks the mail provider for that message with
 *   the platform's own key, and a stranger cannot make up an id that answers.
 *
 * The plain address is therefore usable without a password in it, while a bad
 * key stays a refusal and an unconfigured endpoint is still closed.
 */
export type InboundProof =
  | "signature"
  | "shared-secret"
  | "provider-lookup"
  | "refused"
  | "unconfigured";

export function inboundProof(input: {
  hasSigningSecret: boolean;
  hasSignatureHeader: boolean;
  hasSharedSecret: boolean;
  presentedSecret: boolean;
  sharedSecretMatches: boolean;
  canLookUp: boolean;
}): InboundProof {
  // A configured signing secret is the strongest path, so it is taken as soon as
  // the header is there; the caller then verifies it and refuses a mismatch.
  if (input.hasSigningSecret && input.hasSignatureHeader) return "signature";
  // Something was offered in place of a signature: it has to be the right thing.
  if (input.hasSharedSecret && input.presentedSecret) {
    return input.sharedSecretMatches ? "shared-secret" : "refused";
  }
  // A signing secret is configured but this call carries no signature at all —
  // that is a stranger, not a sender that cannot sign.
  if (input.hasSigningSecret) return "refused";
  // No guard was ever configured: the endpoint stays closed rather than becoming
  // an open relay.
  if (!input.hasSharedSecret) return "unconfigured";
  // A guard exists, the call simply does not carry it: fall back to the message.
  return input.canLookUp ? "provider-lookup" : "refused";
}
