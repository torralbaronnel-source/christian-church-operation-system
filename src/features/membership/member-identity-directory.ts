// The rules for a person's permanent QR identity, kept free of any database or
// React import so both waves of code can use them.
//
// The problem these rules exist for: a member number like `CCOS-2026-00001` is
// a church's own count, not a person. Three churches may each hand that number
// to a different person, so a QR built from the number would identify whoever
// came back first. The QR therefore carries an opaque random token, and the
// person carries a separate platform-wide identity of their own.

/** The path a permanent identity QR points at, e.g. `https://coss.life/q/<token>`. */
export const qrPathPrefix = "/q/";

/**
 * A token that may appear in a QR: at least 24 characters of URL-safe text.
 *
 * Deliberately strict. A member number is refused here, so a payload can never
 * be read as a number by accident, and a short or patterned value is refused
 * because a guessable token would let anyone walk into a member's record.
 */
const tokenPattern = /^[A-Za-z0-9_-]{24,64}$/;

/** A member number, which is never a token and never a scan target on its own. */
const memberNoPattern = /CCOS-\d{4}-\d{4,5}/i;

export function isQrToken(value: string): boolean {
  return tokenPattern.test(value.trim());
}

/**
 * The string a QR carries for a token.
 *
 * A full https URL rather than a `coss://` deep link, because a phone's own
 * camera app opens a URL and does nothing with a custom scheme.
 */
export function qrPayloadFor(token: string, host = "coss.life"): string {
  return `https://${host}${qrPathPrefix}${token.trim()}`;
}

/**
 * The token inside whatever a scanner read: the URL above, a bare token, a
 * `coss://person/<token>` deep link, or a JSON blob carrying the URL.
 * Returns undefined when there is no token, which is how a member number keeps
 * its old path and never gets mistaken for a credential.
 */
export function tokenFromScan(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;

  // A member number must never be treated as a token, even though it is short
  // enough to fail the pattern anyway. Stated here so the rule is explicit.
  if (memberNoPattern.test(text)) return undefined;

  const pathHit = text.match(/\/(?:q|person)\/+([A-Za-z0-9_-]{24,64})/);
  if (pathHit?.[1]) return pathHit[1];

  if (isQrToken(text)) return text;
  return undefined;
}

/* ── What a scan means ────────────────────────────────────────────────────── */

/**
 * Everything the scanner learned, reduced to the honest answers.
 *
 * `matched` reveals the roll record of the church that is scanning. `visitor`
 * reveals less: only the name on the card and the church that holds it, which
 * is exactly what an usher needs to receive a guest from elsewhere.
 */
export type ScanKind = "matched" | "visitor" | "unknown" | "revoked" | "not_a_member";

export type ScanOutcome = { kind: ScanKind; message: string };

/** The scan found no identity at all: a wrong code, or someone else's. */
export const unknownScanMessage = "That QR code is not recognised. Ask the office for a new one.";

/** The identity exists but its credential was withdrawn. */
export const revokedScanMessage =
  "That QR code has been revoked. Ask the church office for a new one.";

/**
 * The person is known, but has no membership in the church that scanned them.
 *
 * The sentence names the church and stops there: the scanner must not learn
 * which other church holds them, and must never be shown another church's
 * membership record.
 */
export function notAMemberMessage(churchName: string): string {
  return `This person has no membership in ${churchName}. Nothing was recorded.`;
}

/**
 * The person is known and was on this church's roll, but that roll row is closed.
 *
 * Said out loud rather than dressed up as "no membership": an usher holding a
 * card for a real member needs to know the office has to restore it, not be told
 * the person was never here.
 */
export function endedMembershipMessage(churchName: string): string {
  return `This person's membership in ${churchName} is not active, so they were not recorded. The church office can restore it.`;
}

/**
 * Decide what the scanner says, from facts a caller has already established.
 *
 * Pure on purpose: the caller does the lookups, this decides the sentence, so
 * the four outcomes are provable without a database.
 */
export function scanOutcome(input: {
  /** The credential exists and its status allows it to be used. */
  tokenUsable: boolean;
  /**
   * Did this registry ever hold this code? A pass that was stored and then
   * withdrawn is revoked; a code nobody ever issued was never ours, and calling
   * it "revoked" sends the usher to the office for a card that never existed.
   * Omitted means counted as known, which keeps older callers honest.
   */
  credentialKnown?: boolean;
  identityFound: boolean;
  membershipFound: boolean;
  /** The person is on the roll, but that row is closed (left, or archived). */
  membershipEnded?: boolean;
  churchName: string;
}): ScanOutcome {
  if (!input.tokenUsable) {
    return input.credentialKnown === false
      ? { kind: "unknown", message: unknownScanMessage }
      : { kind: "revoked", message: revokedScanMessage };
  }
  if (!input.identityFound) return { kind: "unknown", message: unknownScanMessage };
  if (!input.membershipFound) {
    return {
      kind: "not_a_member",
      message: input.membershipEnded
        ? endedMembershipMessage(input.churchName)
        : notAMemberMessage(input.churchName),
    };
  }
  return { kind: "matched", message: "" };
}

/**
 * How a matched person is introduced, always inside the scanning church:
 * `<full name> · CCOS-2026-00001` is that church's own number, not a global one.
 */
export function matchedScanLine(fullName: string, memberNo: string): string {
  return `${fullName} · ${memberNo}`;
}

/** How a check-in is filed: on a roll this church may read, or as a guest. */
export type AttendanceStatus = "member" | "visitor";

export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  member: "Member",
  visitor: "Visitor",
};

/** A status that came from a database, narrowed to the two that exist. */
export function attendanceStatusOf(value: string | null | undefined): AttendanceStatus {
  return value === "visitor" ? "visitor" : "member";
}

/** A rolled-up identity is still the same person, so the scan follows the link. */
export function effectiveIdentityId(id: string, mergedIntoId: string | null | undefined): string {
  const next = mergedIntoId?.trim();
  return next ? next : id;
}
