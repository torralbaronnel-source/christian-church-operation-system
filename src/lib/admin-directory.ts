// The rules behind the Admins board on the platform console.
//
// The problem these rules exist for: `church_admins` holds one row per church, so
// one person who runs three churches appeared three times — and an operator had
// no way to tell whether that was one login or three accounts that happen to
// share an address. They saw "Joyful Papilla" twice with no explanation.
//
// So the board groups by the address, because the address IS the login. One
// person is one row, carrying every church they run. A second WorkOS account for
// the same address becomes a visible warning instead of a mystery.

import { canonicalEmail } from "./login-identity-directory";

/** One church seat, exactly as the church row and its admin row hold it. */
export type AdminSeat = {
  adminId: string;
  churchId: string;
  churchName: string;
  title: string;
  status: string;
  memberNo?: string | undefined;
  workosUserId?: string | undefined;
};

/** The source rows the console already has: every church, with its admins. */
export type AdminSourceRow = {
  churchId: string;
  churchName: string;
  admin: {
    id: string;
    email: string;
    fullName?: string | undefined;
    phone?: string | undefined;
    avatarUrl?: string | undefined;
    title?: string | undefined;
    status: string;
    memberNo?: string | undefined;
    workosUserId?: string | undefined;
  };
};

/** What needs attention on one login, worst first. */
export type AdminHealth = "duplicate" | "unlinked" | "off-roll" | "ok";

/** One person, and every church their single password opens. */
export type AdminLogin = {
  email: string;
  fullName: string;
  phone?: string | undefined;
  avatarUrl?: string | undefined;
  seats: AdminSeat[];
  /** Distinct WorkOS ids among the seats. More than one is a real defect. */
  identities: string[];
  /** Distinct churches this login opens, in the order they first appear. */
  churches: string[];
  health: AdminHealth;
  /** "active", "revoked", … or "mixed" when the seats disagree. */
  status: string;
};

const ADMIN_STATUSES = ["active", "invited", "pending", "revoked", "locked"] as const;

export type AdminStatus = (typeof ADMIN_STATUSES)[number];

export function asAdminStatus(value: string): AdminStatus {
  return (ADMIN_STATUSES as readonly string[]).includes(value)
    ? (value as AdminStatus)
    : "active";
}

/**
 * Group every church's admin rows by the address.
 *
 * Pure: no database, no React, so the console and the API can both use it. A row
 * with a blank address is never dropped — it becomes its own group keyed by the
 * admin id, because hiding an admin is worse than showing an odd row.
 */
export function groupAdminLogins(rows: AdminSourceRow[]): AdminLogin[] {
  const groups = new Map<string, AdminLogin>();

  for (const row of rows) {
    const key = canonicalEmail(row.admin.email) || `missing:${row.admin.id}`;
    const seat: AdminSeat = {
      adminId: row.admin.id,
      churchId: row.churchId,
      churchName: row.churchName,
      title: (row.admin.title ?? "").trim() || "Church Administrator",
      status: row.admin.status,
      ...(row.admin.memberNo ? { memberNo: row.admin.memberNo } : {}),
      ...(row.admin.workosUserId ? { workosUserId: row.admin.workosUserId } : {}),
    };

    const existing = groups.get(key);
    if (existing) {
      existing.seats.push(seat);
      if (!existing.fullName) existing.fullName = (row.admin.fullName ?? "").trim();
      existing.phone ??= row.admin.phone;
      existing.avatarUrl ??= row.admin.avatarUrl;
      continue;
    }

    groups.set(key, {
      email: canonicalEmail(row.admin.email),
      fullName: (row.admin.fullName ?? "").trim(),
      ...(row.admin.phone ? { phone: row.admin.phone } : {}),
      ...(row.admin.avatarUrl ? { avatarUrl: row.admin.avatarUrl } : {}),
      seats: [seat],
      identities: [],
      churches: [],
      health: "ok",
      status: row.admin.status,
    });
  }

  for (const login of groups.values()) {
    login.identities = [
      ...new Set(login.seats.map((seat) => (seat.workosUserId ?? "").trim()).filter(Boolean)),
    ];
    login.churches = [...new Set(login.seats.map((seat) => seat.churchId))];
    login.health = healthOf(login);
    const statuses = new Set(login.seats.map((seat) => seat.status));
    login.status = statuses.size === 1 ? [...statuses][0]! : "mixed";
    if (!login.fullName) login.fullName = login.email || "Unnamed admin";
  }

  return [...groups.values()].sort(byAttentionThenName);
}

/** The worst thing wrong with this login, or "ok" when nothing is. */
export function healthOf(login: AdminLogin): AdminHealth {
  if (login.identities.length > 1) return "duplicate";
  if (login.seats.some((seat) => !(seat.workosUserId ?? "").trim())) return "unlinked";
  if (login.seats.some((seat) => !seat.memberNo)) return "off-roll";
  return "ok";
}

/** Even when the seats hold different reasons, the sharper one wins. */
const healthRank: Record<AdminHealth, number> = { duplicate: 0, unlinked: 1, "off-roll": 2, ok: 3 };

function byAttentionThenName(a: AdminLogin, b: AdminLogin): number {
  const rank = healthRank[a.health] - healthRank[b.health];
  if (rank !== 0) return rank;
  return a.fullName.localeCompare(b.fullName) || a.email.localeCompare(b.email);
}

/**
 * One sentence saying what this login is, in the operator's own terms.
 *
 * The whole point of the rebuild: "opens 3 churches" is the sentence the old
 * screen never printed, which is why two identical rows looked like a bug.
 */
export function adminLoginSummary(login: AdminLogin): string {
  const churchCount = login.churches.length;
  if (churchCount === 0) return "No church seat";
  const churches = churchCount === 1 ? "1 church" : `${churchCount} churches`;
  if (login.health === "duplicate") {
    return `2 accounts share this address · ${churches}`;
  }
  if (login.health === "unlinked") {
    return `${churches} · no login on ${login.seats.filter((s) => !(s.workosUserId ?? "").trim()).length} of them`;
  }
  return `1 password opens ${churches}`;
}

/** How many seats this login holds in one church — normally exactly one. */
export function seatsInChurch(login: AdminLogin, churchId: string): number {
  return login.seats.filter((seat) => seat.churchId === churchId).length;
}

/**
 * Refuse to remove a church's only admin.
 *
 * A church with no admin cannot be administered at all: nobody can sign in to
 * grant the next person access from inside it. That is a real lockout, so the
 * removal is refused with the reason the board prints as-is.
 */
export function removeSeatRefusal(
  rows: AdminSourceRow[],
  adminId: string,
): string | null {
  const row = rows.find((entry) => entry.admin.id === adminId);
  if (!row) return "That admin is no longer on this church.";
  const adminsHere = rows.filter((entry) => entry.churchId === row.churchId);
  if (adminsHere.length <= 1) {
    return "This is the church's only admin. Give someone else a seat first, or the church is locked out.";
  }
  return null;
}

/** Who needs attention, for the tiles at the top of the board. */
export function adminBoardTotals(logins: AdminLogin[]) {
  return {
    logins: logins.length,
    seats: logins.reduce((sum, login) => sum + login.seats.length, 0),
    shared: logins.filter((login) => login.churches.length > 1).length,
    duplicates: logins.filter((login) => login.health === "duplicate").length,
    unlinked: logins.filter((login) => login.health === "unlinked").length,
    offRoll: logins.filter((login) => login.health === "off-roll").length,
  };
}

/** The address a credential slip should be handed to: the one WorkOS knows. */
export function credentialAddress(login: AdminLogin): string {
  return login.email;
}

/** "2 seats here" — the seat count for one church, said plainly. */
export function seatCountLabel(count: number): string {
  return count === 1 ? "1 seat" : `${count} seats`;
}

/** A seat is shut when its status says so. Nothing else locks a seat. */
export function seatIsLocked(status: string): boolean {
  return status === "locked";
}

/** A seat that is neither locked nor revoked is one an operator can still use. */
export function seatIsOpen(status: string): boolean {
  return status !== "locked" && status !== "revoked";
}

/**
 * Refuse to lock a church's last open admin.
 *
 * Locking that seat would shut every door into the church at once: nobody could
 * sign in to unlock it again, so the console would be the only way back in. That
 * is the same lockout as removing the seat, and it is refused with the sentence
 * the board prints as-is.
 */
export function lockSeatRefusal(rows: AdminSourceRow[], adminId: string): string | null {
  const row = rows.find((entry) => entry.admin.id === adminId);
  if (!row) return "That admin is no longer on this church.";
  if (!seatIsOpen(row.admin.status)) return null;
  const open = rows.filter(
    (entry) => entry.churchId === row.churchId && seatIsOpen(entry.admin.status),
  );
  if (open.length <= 1) {
    return "This is the church's last open admin. Locking it would shut the church out — give someone else a seat first.";
  }
  return null;
}

/** Status wording an operator can act on, not a raw enum value. */
export function adminStatusLabel(status: string): string {
  switch (status) {
    case "active":
      return "Active";
    case "invited":
      return "Invited";
    case "pending":
      return "Pending";
    case "revoked":
      return "Revoked";
    case "locked":
      return "Locked";
    case "mixed":
      return "Mixed";
    default:
      return "Active";
  }
}
