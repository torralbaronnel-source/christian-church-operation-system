import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db.server";
import { churchMembers } from "./schema";
import { createMember } from "@/features/membership/membership.server";

// Server-only: the "no admin without a member" rule.
//
// A pastor or church admin is never a phantom account that exists only to sign
// in. Every admin is an active member of that local church body, so they appear
// on the Member Directory like everyone else, with a permanent member number
// that is never reissued.
//
// The roll row is created through the membership feature itself rather than a
// second insert here, so a member enrolled this way gets exactly what a member
// added by hand gets: a permanent number from the church's counter, a free id,
// a household filing and an audit entry.

export type AdminMemberLink = {
  /** The permanent member number, e.g. CCOS-2026-00001. */
  memberNo: string;
  /** True when this call created the roll row; false when it already existed. */
  created: boolean;
};

/** Split a display name the way the roll stores it: first name, then the rest. */
export function splitMemberName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? "";
  const lastName = parts.slice(1).join(" ") || firstName;
  return { firstName, lastName };
}

/**
 * The roll row for one admin, matched case-insensitively on email.
 *
 * Emails are stored as typed, and a WorkOS identity may report
 * `Pastor@church.org` while the roll holds `pastor@church.org` — comparing the
 * text exactly would report a linked admin as missing and then create a second
 * roll row for the same person.
 */
export async function findAdminMember(
  churchId: string,
  email: string,
): Promise<{ id: string; memberNo: string } | null> {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;
  const db = await getDb();
  const [row] = await db
    .select({ id: churchMembers.id, memberNo: churchMembers.permanentMemberNo })
    .from(churchMembers)
    .where(
      and(
        eq(churchMembers.churchId, churchId),
        sql`lower(trim(${churchMembers.email})) = ${needle}`,
      ),
    )
    .limit(1);
  return row ? { id: row.id, memberNo: row.memberNo } : null;
}

/**
 * Guarantees the admin appears on the church roll.
 *
 * Idempotent: an admin already on the roll keeps their record and their existing
 * permanent number, so running it again never renumbers a person or duplicates
 * them. A roll row that fails to be created is reported, not thrown — the admin
 * record already exists by then and losing the email must not undo it.
 */
export async function enrollAdminAsMember(params: {
  churchId: string;
  fullName: string;
  email: string;
  title: string;
  phone?: string | null | undefined;
}): Promise<{ ok: true; link: AdminMemberLink } | { ok: false; error: string }> {
  const existing = await findAdminMember(params.churchId, params.email);
  if (existing) return { ok: true, link: { memberNo: existing.memberNo, created: false } };

  const { firstName, lastName } = splitMemberName(params.fullName);
  if (!firstName) {
    return { ok: false, error: "A member needs a name, and this admin has none." };
  }

  // "church-admin" is the acting role: the roll is being enrolled by platform
  // staff, who hold authority over every tenant.
  const created = await createMember({
    churchId: params.churchId,
    actorRole: "church-admin",
    title: params.title || undefined,
    firstName,
    lastName,
    email: params.email.trim().toLowerCase(),
    phone: params.phone?.trim() || undefined,
    status: "active",
    ministry: null,
  });

  if (!created.ok) return { ok: false, error: created.error };
  return { ok: true, link: { memberNo: created.data.permanentMemberNo, created: true } };
}
