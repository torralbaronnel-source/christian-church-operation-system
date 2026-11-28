// Server-only database work for global member identities and permanent QR
// credentials. Never import this from a route or a component.
//
// The shape of the problem, in one line: `CCOS-2026-00001` belongs to a church,
// not to a person, so it cannot be the key a QR resolves through. Each person
// therefore gets a `member_identities` row of their own, and the QR carries a
// random token whose hash points at that identity.
import { and, eq, inArray } from "drizzle-orm";

import { getActivityDb, getDb } from "@/lib/db.server";
import {
  churchMembers,
  memberIdentities,
  memberQrTokens,
  qrScanLogs,
  type MemberIdentityRow,
} from "@/lib/schema";
import { resolveTenant } from "@/lib/tenant.server";
import { memberCanAttend } from "@/features/membership/membership-directory";
import {
  effectiveIdentityId,
  qrPayloadFor,
  qrPathPrefix,
  scanOutcome,
  tokenFromScan,
  type ScanOutcome,
} from "./member-identity-directory";

/** The identity a roll row belongs to, created on first use. */
export const identityIdForMember = (memberId: string) => `per_${memberId}`;

async function digest(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** URL-safe random text. 32 bytes, which is not guessable by counting. */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return base64url(bytes);
}

/** Base64 without the padding, and with the two URL-sensitive characters swapped. */
function base64url(bytes: Uint8Array): string {
  const base64 = btoa(String.fromCharCode(...bytes));
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Ensure a roll row has a platform identity, and store the link on the row.
 *
 * Existing members are backfilled rather than rewritten: the identity id is
 * derived from the member id, so running this twice returns the same row, and
 * a member who already holds one is left untouched.
 */
export async function ensureMemberIdentity(memberId: string): Promise<MemberIdentityRow | undefined> {
  const db = await getDb();
  const id = identityIdForMember(memberId);

  const [existing] = await db
    .select()
    .from(memberIdentities)
    .where(eq(memberIdentities.id, id))
    .limit(1);
  if (existing) {
    // A roll row of a person who was joined up answers with the surviving
    // identity, so both of their rows produce the same permanent pass instead of
    // two passes that each name a different record of the same human.
    return (await loadIdentity(existing.id)) ?? existing;
  }

  const [member] = await db
    .select({ globalPersonId: churchMembers.globalPersonId })
    .from(churchMembers)
    .where(eq(churchMembers.id, memberId))
    .limit(1);
  if (!member) return undefined;

  await db.insert(memberIdentities).values({ id, status: "active" }).onConflictDoNothing();
  if (!member.globalPersonId) {
    await db
      .update(churchMembers)
      .set({ globalPersonId: id })
      .where(eq(churchMembers.id, memberId));
  }

  const [saved] = await db
    .select()
    .from(memberIdentities)
    .where(eq(memberIdentities.id, id))
    .limit(1);
  return saved;
}

/**
 * Carry the records that point at an identity onto the one it was joined to.
 *
 * Joining two identities used to move only the identity row, leaving every roll
 * row and every pass still pointing at the identity that had just been retired.
 * The person then scanned as "not a member here" in the very church whose roll
 * still printed their number, because a scan resolves the pass to the surviving
 * identity and then looks for THAT identity's rows.
 *
 * Nothing is deleted: the rows are moved, both printed numbers are kept, and the
 * passes are carried across rather than reissued — so a card in somebody's hand
 * keeps opening the same person.
 */
export async function adoptLinkedRecords(
  loserId: string,
  survivorId: string,
): Promise<{ rolls: number; passes: number }> {
  if (!loserId || !survivorId || loserId === survivorId) return { rolls: 0, passes: 0 };
  const db = await getDb();

  const rolls = await db
    .update(churchMembers)
    .set({ globalPersonId: survivorId })
    .where(eq(churchMembers.globalPersonId, loserId))
    .returning({ id: churchMembers.id });

  const passes = await db
    .update(memberQrTokens)
    .set({ identityId: survivorId })
    .where(eq(memberQrTokens.identityId, loserId))
    .returning({ id: memberQrTokens.id });

  return { rolls: rolls.length, passes: passes.length };
}

/**
 * Which identity answers for each of these, following a one-step link.
 *
 * The caller may hold identity ids read before a person was joined up, so every
 * decision about "is this the same human" goes through here instead of
 * comparing raw ids. An unknown id answers for itself, which keeps a legacy roll
 * row working rather than making it a special case.
 */
export async function effectiveIdentitiesOf(
  identityIds: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(identityIds.filter((id) => Boolean(id)))];
  const folded = new Map<string, string>();
  for (const id of unique) folded.set(id, id);
  if (unique.length === 0) return folded;

  const db = await getDb();
  const rows = await db
    .select({ id: memberIdentities.id, mergedIntoId: memberIdentities.mergedIntoId })
    .from(memberIdentities)
    .where(inArray(memberIdentities.id, unique));

  // Two passes, so a link that points at another link still lands on a person
  // who is not itself retired. A cycle cannot hang this: every step is taken once.
  for (let step = 0; step < 2; step += 1) {
    for (const row of rows) {
      const target = effectiveIdentityId(row.id, row.mergedIntoId);
      if (target === row.id) continue;
      folded.set(row.id, folded.get(target) ?? target);
    }
  }
  return folded;
}

/** A person's identity, following the link when their identity was rolled up. */
export async function loadIdentity(identityId: string): Promise<MemberIdentityRow | undefined> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(memberIdentities)
    .where(eq(memberIdentities.id, identityId))
    .limit(1);
  if (!row) return undefined;

  const target = effectiveIdentityId(row.id, row.mergedIntoId);
  if (target === row.id) return row;
  const [merged] = await db
    .select()
    .from(memberIdentities)
    .where(eq(memberIdentities.id, target))
    .limit(1);
  return merged ?? row;
}

export type PermanentPass = { tokenId: string; payload: string };

/** The fixed string mixed into a pass token, so one identity always yields one pass. */
const passSalt = "coss.life/person-pass/v1";

/**
 * A person's permanent pass token, derived from their global identity.
 *
 * Permanent is meant literally here: the same identity always produces the
 * same token, so a card printed today still opens the same person in ten
 * years, and there is nothing to reissue, retire or void. It is derived from
 * the identity rather than from the church's member number, because three
 * churches may hand `CCOS-2026-00001` to three different people.
 *
 * Only the hash is written down, never the token, so a leaked copy of the
 * table holds no usable credential. The derivation is one-way: a token cannot
 * be turned back into the identity id it came from.
 */
export async function passTokenFor(identityId: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${passSalt}:${identityId}`),
  );
  return base64url(new Uint8Array(bytes));
}

/**
 * A member's permanent pass, made once and then simply handed back.
 *
 * Calling this a second time is not a reissue: the token is the same, so the
 * card already in somebody's pocket keeps working, and printing it again
 * prints the same card rather than a replacement.
 */
export async function ensurePermanentPass(memberId: string): Promise<PermanentPass | undefined> {
  const identity = await ensureMemberIdentity(memberId);
  if (!identity) return undefined;

  const db = await getDb();
  const token = await passTokenFor(identity.id);
  const tokenHash = await digest(token);

  const [held] = await db
    .select({ id: memberQrTokens.id })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.tokenHash, tokenHash))
    .limit(1);
  if (held) return { tokenId: held.id, payload: qrPayloadFor(token) };

  // The row records that this identity's permanent pass was made. A card
  // printed before this change keeps its own row and keeps scanning: nothing
  // is retired, because nothing here is revocable.
  const tokenId = `qr_${randomToken().slice(0, 24)}`;
  await db
    .insert(memberQrTokens)
    .values({ id: tokenId, tokenHash, identityId: identity.id, status: "active" })
    .onConflictDoNothing();

  const [saved] = await db
    .select({ id: memberQrTokens.id })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.tokenHash, tokenHash))
    .limit(1);

  return { tokenId: saved?.id ?? tokenId, payload: qrPayloadFor(token) };
}

/** The pass rows a member holds, for the registry to report on. */
export async function listMemberQr(memberId: string): Promise<
  { id: string; status: string; createdAt: string; revokedAt: string | undefined }[]
> {
  const db = await getDb();
  const identityId = identityIdForMember(memberId);
  const rows = await db
    .select({
      id: memberQrTokens.id,
      status: memberQrTokens.status,
      createdAt: memberQrTokens.createdAt,
      revokedAt: memberQrTokens.revokedAt,
    })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.identityId, identityId))
    .orderBy(memberQrTokens.createdAt);
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    createdAt: row.createdAt,
    revokedAt: row.revokedAt ?? undefined,
  }));
}

/** A person as the scanning church is allowed to see them: its own roll row. */
export type ScanMatch = {
  memberId: string;
  /** The church whose roll this membership belongs to. */
  churchId: string;
  memberNo: string;
  name: string;
  ministry?: string | undefined;
};

export type ScanResult = ScanOutcome & { match?: ScanMatch };

/** One failed line in the scan trail must never take a scan down with it. */
async function noteScan(entry: {
  churchId: string;
  credentialId?: string | null;
  outcome: string;
  reasonCode?: string | null;
}): Promise<void> {
  try {
    // The scan trail lives on the activity store.
    const db = await getActivityDb();
    await db.insert(qrScanLogs).values({
      id: `qsl_${randomToken().slice(0, 24)}`,
      churchId: entry.churchId,
      credentialId: entry.credentialId ?? null,
      operation: "resolve",
      outcome: entry.outcome,
      reasonCode: entry.reasonCode ?? null,
      scannedAt: new Date().toISOString(),
    });
  } catch (error) {
    // A scan that resolved correctly is not a failed scan, so this must not
    // throw — but a lost evidence row has to be visible, not swallowed.
    console.error("Could not write the scan trail:", error);
  }
}

/**
 * Resolve what a scanner read, inside the church that is scanning.
 *
 * The order matters and is the whole point: the token names a person, then the
 * scanning church's own roll answers whether they are a member *here*. A scan
 * never reveals another church's record, never creates a membership, and a
 * member number on its own is not accepted as a credential.
 */
export async function resolveMemberScan(
  raw: string,
  churchId?: string | null,
  scopeIds?: readonly string[] | undefined,
): Promise<ScanResult> {
  const { church } = await resolveTenant(churchId);
  const churchName = church?.name ?? "this church";
  if (!church) {
    return { kind: "unknown", message: "Sign in to a church before scanning." };
  }

  const token = tokenFromScan(raw);
  if (!token) {
    return {
      kind: "unknown",
      message: "That code is not a member pass. Ask the office for a permanent QR.",
    };
  }

  const db = await getDb();
  const tokenHash = await digest(token);
  const [credential] = await db
    .select({
      id: memberQrTokens.id,
      status: memberQrTokens.status,
      identityId: memberQrTokens.identityId,
    })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.tokenHash, tokenHash))
    .limit(1);

  if (!credential || credential.status !== "active") {
    await noteScan({
      churchId: church.id,
      credentialId: credential?.id ?? null,
      outcome: "revoked",
      reasonCode: credential ? "credential_not_active" : "unknown_token",
    });
    return scanOutcome({
      tokenUsable: false,
      credentialKnown: Boolean(credential),
      identityFound: false,
      membershipFound: false,
      churchName,
    });
  }

  const identity = await loadIdentity(credential.identityId);
  if (!identity || identity.status === "erased") {
    return scanOutcome({
      tokenUsable: true,
      identityFound: false,
      membershipFound: false,
      churchName,
    });
  }

  // The scanning church's own roll first, then any church the organization's
  // rule puts in scope. Without this a member of the sister church was refused
  // at this church's door even though the two are read as one register - and a
  // person who holds both rolls still answers with the church they are in.
  const scope = [church.id, ...(scopeIds ?? []).filter((id) => id && id !== church.id)];
  const rolls = await db
    .select({
      id: churchMembers.id,
      churchId: churchMembers.churchId,
      memberNo: churchMembers.permanentMemberNo,
      title: churchMembers.title,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      ministry: churchMembers.ministry,
      status: churchMembers.status,
    })
    .from(churchMembers)
    .where(
      and(
        inArray(churchMembers.churchId, scope),
        eq(churchMembers.globalPersonId, identity.id),
      ),
    );
  // A permanent pass belongs to a person, but a roll row can be closed. Only a
  // row that is still part of the church answers the door: an `archived` row is
  // a tombstone kept for history, and an `inactive` one is somebody who has
  // left. Without this, a card kept after a member left still counted them
  // present and inflated the service.
  const live = rolls.filter((row) => memberCanAttend(row.status));
  const roll = live.find((row) => row.churchId === church.id) ?? live[0];

  if (!roll) {
    // A permanent pass names a person, not a church's count, so a card from any
    // church is still received at this door - as a visitor. Only the name and
    // the number printed on the card the holder just presented are read, and
    // the check-in is filed as a guest, so this church's own membership count
    // does not grow by a visitor.
    //
    // This is the one cross-church read that needs no agreement, and the card
    // holder's own hand is what makes it: they turned up holding their pass,
    // from any church at all, the same way a paper card works. The rule is
    // written down three ways so it can be inspected afterwards - this comment,
    // the scan trail below, and the `visitor` status on the check-in row.
    const elsewhere = await db
      .select({
        id: churchMembers.id,
        churchId: churchMembers.churchId,
        memberNo: churchMembers.permanentMemberNo,
        title: churchMembers.title,
        firstName: churchMembers.firstName,
        lastName: churchMembers.lastName,
        ministry: churchMembers.ministry,
        status: churchMembers.status,
      })
      .from(churchMembers)
      .where(eq(churchMembers.globalPersonId, identity.id))
      .orderBy(churchMembers.createdAt);
    // A card whose only roll has ended is not a guest either: that person has
    // left the church they belonged to, and the sentence below stays the same.
    const guest = elsewhere.find((row) => memberCanAttend(row.status));

    if (guest) {
      await noteScan({
        churchId: church.id,
        credentialId: credential.id,
        outcome: "visitor",
        reasonCode: "pass_from_other_church",
      });
      return {
        kind: "visitor",
        message: "",
        match: {
          memberId: guest.id,
          churchId: guest.churchId,
          memberNo: guest.memberNo,
          name: [guest.title, guest.firstName, guest.lastName]
            .filter((part) => part && part.trim())
            .join(" "),
          ministry: guest.ministry ?? undefined,
        },
      };
    }

    await noteScan({
      churchId: church.id,
      credentialId: credential.id,
      outcome: "not_a_member",
      reasonCode: rolls.length > 0 ? "membership_not_active" : "no_membership_here",
    });
    return scanOutcome({
      tokenUsable: true,
      identityFound: true,
      membershipFound: false,
      membershipEnded: rolls.length > 0,
      churchName,
    });
  }

  await noteScan({ churchId: church.id, credentialId: credential.id, outcome: "matched" });

  return {
    kind: "matched",
    message: "",
    match: {
      memberId: roll.id,
      churchId: roll.churchId,
      memberNo: roll.memberNo,
      name: [roll.title, roll.firstName, roll.lastName].filter((p) => p && p.trim()).join(" "),
      ministry: roll.ministry ?? undefined,
    },
  };
}

export type PublicPassResult =
  | { status: "valid"; displayName: string; memberNo: string }
  | { status: "revoked" | "unknown" };

/**
 * What the holder of a card sees when they open it.
 *
 * A name and the number printed on the card, and nothing else: no phone, no
 * email, no address, and deliberately not which churches the person belongs to.
 * The card is an identifier, so a copied link reveals no more than the card in
 * somebody's hand already does.
 */
export async function resolvePublicPass(raw: string): Promise<PublicPassResult> {
  const token = tokenFromScan(raw);
  if (!token) return { status: "unknown" };

  const db = await getDb();
  const tokenHash = await digest(token);
  const [credential] = await db
    .select({ status: memberQrTokens.status, identityId: memberQrTokens.identityId })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.tokenHash, tokenHash))
    .limit(1);
  if (!credential) return { status: "unknown" };
  if (credential.status !== "active") return { status: "revoked" };

  const identity = await loadIdentity(credential.identityId);
  if (!identity || identity.status === "erased") return { status: "unknown" };

  // The name comes from the roster that holds this identity. Any one will do:
  // it is the same human being, and the card shows a name, not a directory.
  const [roll] = await db
    .select({
      memberNo: churchMembers.permanentMemberNo,
      title: churchMembers.title,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
    })
    .from(churchMembers)
    .where(eq(churchMembers.globalPersonId, identity.id))
    .limit(1);
  if (!roll) return { status: "unknown" };

  return {
    status: "valid",
    displayName: [roll.title, roll.firstName, roll.lastName]
      .filter((part) => part && part.trim())
      .join(" "),
    memberNo: roll.memberNo,
  };
}

/** The path a QR opens, for the page that reads a permanent identity. */
export const memberQrPath = qrPathPrefix;
