// The rules behind "one email address is one login", free of database and React
// imports so both the console and the API can use them.
//
// The problem these rules exist for: a church owns every row that points at a
// login, so the same address in five churches looked like five unrelated
// things. A creation flow that skipped the WorkOS lookup then minted a second
// account for one person — and because WorkOS keys a person by email, the
// second account broke the church that person already signed in to.
//
// So the address itself becomes the platform's identity key, and every creation
// path asks this module before it writes anything.

/** The canonical form of an address: trimmed and lower-cased, once, everywhere. */
export function canonicalEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Deliberately loose: shape only. WorkOS is the authority on whether it exists. */
const emailShape = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function looksLikeEmail(value: string): boolean {
  return emailShape.test(canonicalEmail(value));
}

/** What the guardrail decided about an address. */
export type LoginClaim =
  | { verdict: "new" }
  | { verdict: "link"; workosUserId: string | null; churches: string[] }
  | { verdict: "refuse"; reason: string };

/** A church that already signs someone in. */
export type LoginUse = { churchId: string; churchName: string; workosUserId: string | null };

/**
 * Decide whether an address may be used for a creation flow.
 *
 * `existingWorkosUserId` is the id the registry already recorded, and `uses` is
 * what the live church rows say. A refusal only names a church when the address
 * genuinely signs in there; an address that is merely registered but has no login
 * yet is not a refusal, because finishing that login is the correct next step.
 */
export function claimLogin(params: {
  email: string;
  existingWorkosUserId: string | null;
  uses: LoginUse[];
}): LoginClaim {
  const email = canonicalEmail(params.email);
  if (!looksLikeEmail(email)) {
    return { verdict: "refuse", reason: "That email address does not look right." };
  }

  const known = (params.existingWorkosUserId ?? "").trim();
  if (!known && params.uses.length === 0) return { verdict: "new" };

  // An address that already signs in somewhere is adopted, never re-created.
  return {
    verdict: "link",
    workosUserId: known || params.uses.find((use) => use.workosUserId)?.workosUserId || null,
    churches: params.uses.map((use) => use.churchName),
  };
}

/**
 * The sentence the console shows before a second church is created for an admin
 * who already has a login. Empty when there is nothing to warn about.
 *
 * Stated as a fact, not a question: the person is not being asked to approve a
 * duplicate, because no duplicate is going to be created.
 */
export function linkingNotice(email: string, claim: LoginClaim): string {
  if (claim.verdict !== "link") return "";
  const where =
    claim.churches.length > 0 ? ` It already opens ${claim.churches.join(" and ")}.` : "";
  return `${canonicalEmail(email)} already has a login.${where} It will be linked to this church instead of invited again.`;
}

/**
 * What to say when a repair is needed: the same address pointing at two
 * different logins. The surviving id is the one already used elsewhere.
 */
export function repairPlan(params: { email: string; seenWorkosUserIds: string[] }): {
  email: string;
  keep: string | null;
  drop: string[];
} {
  const ids = params.seenWorkosUserIds.map((id) => (id ?? "").trim()).filter((id) => id.length > 0);
  const unique = Array.from(new Set(ids));
  return {
    email: canonicalEmail(params.email),
    keep: unique[0] ?? null,
    drop: unique.slice(1),
  };
}

/** One account row that holds an address, wherever it lives. */
export type AddressHolder = {
  /** Which table the row is in: a church admin, a portal person, or platform staff. */
  source: "admin" | "portal" | "platform";
  /** The row's own id, so the console can point at it. */
  rowId: string;
  /** The church, for admin and portal rows. Null for platform staff. */
  churchId: string | null;
  email: string;
  workosUserId: string | null;
};

/**
 * Group every row that holds an address into one entry per address.
 *
 * Platform staff are included on purpose. The guardrail the operator asked for is
 * "no two accounts for one address", and a platform operator who is also a church
 * admin is exactly the case that used to need a second password.
 */
export function groupAddresses(
  holders: AddressHolder[],
): Map<
  string,
  {
    email: string;
    rows: AddressHolder[];
    workosUserIds: string[];
    churches: string[];
    platform: boolean;
  }
> {
  const grouped = new Map<
    string,
    {
      email: string;
      rows: AddressHolder[];
      workosUserIds: string[];
      churches: string[];
      platform: boolean;
    }
  >();

  for (const holder of holders) {
    const email = canonicalEmail(holder.email);
    if (!email || !looksLikeEmail(email)) continue;
    const entry = grouped.get(email) ?? {
      email,
      rows: [],
      workosUserIds: [],
      churches: [],
      platform: false,
    };
    entry.rows.push(holder);
    const id = (holder.workosUserId ?? "").trim();
    if (id && !entry.workosUserIds.includes(id)) entry.workosUserIds.push(id);
    if (holder.churchId && !entry.churches.includes(holder.churchId)) {
      entry.churches.push(holder.churchId);
    }
    if (holder.source === "platform") entry.platform = true;
    grouped.set(email, entry);
  }

  return grouped;
}

/**
 * The addresses that are broken: one address, more than one login.
 *
 * A single identity on many churches is the goal, not a duplicate, so it is not
 * reported here. Only two or more distinct identities for one address is a fault
 * — that is what stops the same credentials opening every church.
 */
export function duplicateAddresses(holders: AddressHolder[]): {
  email: string;
  workosUserIds: string[];
  churches: string[];
  platform: boolean;
}[] {
  const out: {
    email: string;
    workosUserIds: string[];
    churches: string[];
    platform: boolean;
  }[] = [];
  for (const entry of groupAddresses(holders).values()) {
    if (entry.workosUserIds.length < 2) continue;
    const { rows: _rows, ...rest } = entry;
    void _rows;
    out.push(rest);
  }
  return out;
}

/**
 * The sentence shown while an operator types an address into a creation form.
 *
 * Empty when the address is new. Otherwise it states, as a fact, what already
 * exists and what will happen — never a question, because nothing is going to be
 * created twice.
 */
export function addressPreview(email: string, holders: AddressHolder[]): string {
  const canonical = canonicalEmail(email);
  if (!canonical) return "";
  if (!looksLikeEmail(canonical)) return "That email address does not look right.";

  const entry = groupAddresses(holders).get(canonical);
  if (!entry) return "New address — one login will be created and the credentials mailed.";

  const places: string[] = [];
  if (entry.platform) places.push("the platform console");
  if (entry.churches.length > 0) {
    places.push(entry.churches.length === 1 ? "1 church" : `${entry.churches.length} churches`);
  }
  const where = places.length > 0 ? ` It already opens ${places.join(" and ")}.` : "";
  if (entry.workosUserIds.length > 1) {
    return `${canonical} already points at ${entry.workosUserIds.length} logins.${where} Repair it in Logins before adding another church.`;
  }
  return `${canonical} already has one login.${where} It will be linked — no second account, and the password stays as it is.`;
}
