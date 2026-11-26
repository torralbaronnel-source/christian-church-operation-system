// Server-only database work for global member identities and permanent QR
// credentials. Never import this from a route or a component.
//
// The shape of the problem, in one line: `CCOS-2026-00001` belongs to a church,
// not to a person, so it cannot be the key a QR resolves through. Each person
// therefore gets a `member_identities` row of their own, and the QR carries a
// random token whose hash points at that identity.
import { and, eq } from "drizzle-orm";

import { getDb } from "@/lib/db.server";
import {
  churchMembers,
  memberIdentities,
  memberQrTokens,
  qrScanLogs,
  type MemberIdentityRow,
} from "@/lib/schema";
import { resolveTenant } from "@/lib/tenant.server";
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
  if (existing) return existing;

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

export type IssuedQr = { tokenId: string; token: string; payload: string };

/**
 * Issue (or reissue) a member's permanent QR pass.
 *
 * The plain token is handed back once, for the card to be printed, and never
 * stored: only its SHA-256 hash reaches the database. Issuing again voids the
 * passes the member still holds, so a card reported lost cannot be quietly
 * reused, and the person's identity does not change when it is reissued.
 */
export async function issueMemberQr(memberId: string): Promise<IssuedQr | undefined> {
  const identity = await ensureMemberIdentity(memberId);
  if (!identity) return undefined;

  const db = await getDb();
  // One live permanent pass per person. Superseded passes keep their rows and
  // their dates, so the history reads honestly.
  await db
    .update(memberQrTokens)
    .set({
      status: "revoked",
      revokedAt: new Date().toISOString(),
      revokedReason: "Replaced by a newer permanent pass.",
    })
    .where(and(eq(memberQrTokens.identityId, identity.id), eq(memberQrTokens.status, "active")));

  const token = randomToken();
  const tokenHash = await digest(token);
  const tokenId = `qr_${randomToken().slice(0, 24)}`;

  await db.insert(memberQrTokens).values({
    id: tokenId,
    tokenHash,
    identityId: identity.id,
    status: "active",
  });

  return { tokenId, token, payload: qrPayloadFor(token) };
}

/**
 * Withdraw a credential.
 *
 * The row stays with its date and reason so the history reads honestly, and a
 * reissued pass is a new row: the person's identity never changes.
 */
export async function revokeMemberQr(
  tokenId: string,
  reason: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = await getDb();
  const [row] = await db
    .select({ id: memberQrTokens.id, status: memberQrTokens.status })
    .from(memberQrTokens)
    .where(eq(memberQrTokens.id, tokenId))
    .limit(1);
  if (!row) return { ok: false, error: "That QR code is not on file." };
  if (row.status === "revoked") return { ok: true };

  await db
    .update(memberQrTokens)
    .set({
      status: "revoked",
      revokedAt: new Date().toISOString(),
      revokedReason: reason.trim() || null,
    })
    .where(eq(memberQrTokens.id, tokenId));

  return { ok: true };
}

/** A member's credentials, newest first, for the office to hand out or void. */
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
    const db = await getDb();
    await db.insert(qrScanLogs).values({
      id: `qsl_${randomToken().slice(0, 24)}`,
      churchId: entry.churchId,
      credentialId: entry.credentialId ?? null,
      operation: "resolve",
      outcome: entry.outcome,
      reasonCode: entry.reasonCode ?? null,
      scannedAt: new Date().toISOString(),
    });
  } catch {
    // A scan that resolved correctly is not a failed scan.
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

  // The scanning church's own roll, reached by global identity. This is the
  // lookup that keeps two churches' identical numbers from colliding.
  const [roll] = await db
    .select({
      id: churchMembers.id,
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
        eq(churchMembers.churchId, church.id),
        eq(churchMembers.globalPersonId, identity.id),
      ),
    )
    .limit(1);

  if (!roll) {
    await noteScan({
      churchId: church.id,
      credentialId: credential.id,
      outcome: "not_a_member",
      reasonCode: "no_membership_here",
    });
    return scanOutcome({
      tokenUsable: true,
      identityFound: true,
      membershipFound: false,
      churchName,
    });
  }

  await noteScan({ churchId: church.id, credentialId: credential.id, outcome: "matched" });

  return {
    kind: "matched",
    message: "",
    match: {
      memberId: roll.id,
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
