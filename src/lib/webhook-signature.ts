// Proof that a webhook really came from the mail provider.
//
// The inbound address is public, so something has to say "this call is genuine"
// without putting a password in the URL. Resend signs every webhook with a
// secret that only the provider and this server hold: the signature is an
// HMAC of the message id, the timestamp and the exact body. A clean address
// stays clean, and a stranger who guesses the address still gets nowhere.
//
// Pure on purpose: no network, no environment, so the whole check is decided
// here and can be tested without a server.

const encoder = new TextEncoder();

/** How far a signed call may be from now before it is treated as a replay. */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export type SignatureCheck = { ok: true } | { ok: false; reason: string };

/** `v1,abc123 v1,def456` → `["abc123", "def456"]`, ignoring other versions. */
export function signatureValues(header: string): string[] {
  const values: string[] = [];
  for (const entry of header.trim().split(/\s+/)) {
    if (!entry) continue;
    const comma = entry.indexOf(",");
    if (comma === -1) continue;
    const version = entry.slice(0, comma).trim();
    const value = entry.slice(comma + 1).trim();
    if (version === "v1" && value) values.push(value);
  }
  return values;
}

/** `whsec_…` → the raw key bytes. Returns null when it is not base64 at all. */
export function decodeWebhookSecret(secret: string): Uint8Array<ArrayBuffer> | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  const body = trimmed.startsWith("whsec_") ? trimmed.slice("whsec_".length) : trimmed;
  return bytesFromBase64(body);
}

/** The exact bytes the provider signs, in the order it signs them. */
export function signedContent(id: string, timestamp: string, body: string): string {
  return `${id}.${timestamp}.${body}`;
}

function bytesFromBase64(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Comparing in constant time keeps a wrong guess from being timed. */
function sameBytes(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

/**
 * Is this call the provider's, unaltered, and recent?
 *
 * The body must be the bytes as they arrived: re-serialising JSON would change
 * the text and every signature would fail, which is why the route reads the raw
 * body before parsing it.
 */
export async function verifyWebhookSignature(input: {
  secret: string;
  id: string;
  timestamp: string;
  signatureHeader: string;
  body: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): Promise<SignatureCheck> {
  if (!input.id.trim()) return { ok: false, reason: "The webhook carried no message id." };
  if (!input.timestamp.trim()) return { ok: false, reason: "The webhook carried no timestamp." };
  const offered = signatureValues(input.signatureHeader);
  if (offered.length === 0) return { ok: false, reason: "The webhook carried no usable signature." };

  const key = decodeWebhookSecret(input.secret);
  if (!key) return { ok: false, reason: "The webhook signing secret is not readable." };

  const sentAt = Number(input.timestamp);
  if (!Number.isFinite(sentAt)) return { ok: false, reason: "The webhook timestamp is not a time." };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
  if (Math.abs(now - sentAt) > tolerance) {
    // An old signed call replayed later would otherwise work forever.
    return { ok: false, reason: "That webhook is too old to trust." };
  }

  let expected: string;
  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      encoder.encode(signedContent(input.id, input.timestamp, input.body)),
    );
    expected = base64FromBytes(new Uint8Array(digest));
  } catch {
    return { ok: false, reason: "The webhook signature could not be checked." };
  }

  if (!offered.some((value) => sameBytes(value, expected))) {
    return { ok: false, reason: "That webhook signature does not match." };
  }
  return { ok: true };
}
