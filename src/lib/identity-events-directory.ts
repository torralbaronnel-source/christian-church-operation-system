// What a WorkOS event is allowed to change here — and what it is never allowed to.
//
// WorkOS answers who a person is. It does not answer which church they may enter,
// what they may do there, or whether they have portal access at all. Those are
// COSS.life's own rows. So of everything WorkOS can send, exactly two events may
// touch our records:
//
//   user.updated  -> the address on the login changed
//   user.deleted  -> the login no longer exists
//
// Everything else is ignored, and `organization_membership.*` is ignored on
// principle: reading a WorkOS organization membership as a church membership
// would hand a church door to anyone the identity provider happened to group
// together, which is precisely the confusion this architecture forbids.
//
// Pure on purpose: no network, no database, so every decision below can be
// tested without a server.

/** The status a registry row carries once its WorkOS login is gone. */
export const REVOKED_LOGIN_STATUS = "revoked";

export type IdentityEventAction =
  | { kind: "email-change"; workosUserId: string; email: string }
  | { kind: "identity-deleted"; workosUserId: string }
  | { kind: "ignore"; reason: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The canonical form of an address: what the unique index is built on. */
export function canonicalAddress(value: unknown): string {
  return text(value).toLowerCase();
}

/**
 * Read one WorkOS event and say what, if anything, it changes.
 *
 * A missing event id, kind or user id is not guessed at: an event that cannot be
 * identified is ignored with the reason recorded, so a malformed call can never
 * be read as "delete this person".
 */
export function identityEventAction(event: {
  id?: unknown;
  event?: unknown;
  data?: unknown;
}): IdentityEventAction {
  const kind = text(event.event);
  if (!kind) return { kind: "ignore", reason: "The event named no kind." };
  const data = (event.data ?? {}) as Record<string, unknown>;
  const workosUserId = text(data["id"]);

  if (kind === "user.deleted") {
    if (!workosUserId) return { kind: "ignore", reason: "The event named no user." };
    return { kind: "identity-deleted", workosUserId };
  }

  if (kind === "user.updated") {
    if (!workosUserId) return { kind: "ignore", reason: "The event named no user." };
    const email = canonicalAddress(data["email"]);
    if (!email) return { kind: "ignore", reason: "The event carried no email address." };
    return { kind: "email-change", workosUserId, email };
  }

  if (kind.startsWith("organization_membership.")) {
    return {
      kind: "ignore",
      reason:
        "A WorkOS organization is not a church here. Grouping inside the provider never grants portal access.",
    };
  }

  return { kind: "ignore", reason: `Nothing here changes on ${kind}.` };
}

export type RegistryMove =
  | { kind: "none"; reason: string }
  | { kind: "move"; from: string; to: string }
  | { kind: "refuse"; reason: string };

/**
 * Decide whether a login's recorded address may follow a change made in WorkOS.
 *
 * Moving the row is not cosmetic: the registry *is* the one-address-one-login
 * guard. If it kept the old address, the next church to invite the person at
 * their new address would see a stranger and mint a second login — the exact
 * duplicate this table exists to prevent.
 *
 * It refuses rather than merges when the new address is already somebody else's
 * login. Two identities cannot become one by an email edit, and quietly doing so
 * would give one person the other's churches.
 */
export function registryMove(input: {
  currentEmail: string | null;
  currentWorkosUserId: string;
  nextEmail: string;
  holderWorkosUserId: string | null;
}): RegistryMove {
  const from = canonicalAddress(input.currentEmail);
  const to = canonicalAddress(input.nextEmail);
  if (!to) return { kind: "none", reason: "The event carried no usable address." };
  if (!from) return { kind: "none", reason: "No login is recorded for this identity yet." };
  if (from === to) return { kind: "none", reason: "That address is already recorded." };

  const mine = text(input.currentWorkosUserId);
  const holder = text(input.holderWorkosUserId);
  if (holder && holder !== mine) {
    return {
      kind: "refuse",
      reason: "That address already signs in as a different login, so it was not taken over.",
    };
  }
  return { kind: "move", from, to };
}
