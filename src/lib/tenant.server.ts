import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches } from "@/lib/schema";
import { requestIdentity } from "./auth-session.server";
import { tenantMatches } from "./auth-directory";
import { organizationReach } from "@/features/permissions/organization-access.server";
import { demoChurch } from "./demo-church";

// Server-only tenancy for the church portal.
//
// Every portal read and write resolves ONE church here and filters its rows by
// that church's id (`church_id` — the tenant column the schema actually uses).
// Rules, learned the hard way:
//   - A named church that does not exist is an error, never a silent fallback
//     to the first church. Falling back is how one tenant's screen shows
//     another tenant's members.
//   - Several churches with none named is the same error: there is no "first"
//     church to lend anyone.
//   - With one church and none named (a single-church install) that church is
//     used, so a small church needs no setup, and it is still exactly one tenant.
// Never import this from a route/component file.

export type TenantChurch = { id: string; slug: string; name: string };

const columns = { id: churches.id, slug: churches.slug, name: churches.name };

/** Every church the picker may offer, oldest first. */
export async function listTenantChurches(): Promise<TenantChurch[]> {
  const identity = await requestIdentity();
  if (identity.session) return [{ id: identity.session.church.id, slug: identity.session.church.slug, name: identity.session.church.name }];
  if (!identity.developer) throw new Error("Sign in required.");
  const db = await getDb();
  return db.select(columns).from(churches).orderBy(asc(churches.createdAt));
}

/**
 * The one church a request belongs to.
 *
 * `undefined` means "no church exists yet"; `notFound` means the caller named a
 * church that is not in the database — the caller must fail, not borrow another
 * tenant's rows. `ambiguous` means several churches exist and the caller named
 * none, so there is no single right answer: guessing is how one tenant's screen
 * ends up showing another tenant's rows.
 */
export async function resolveTenant(
  churchId?: string | null,
): Promise<{ church?: TenantChurch; notFound?: string; ambiguous?: boolean }> {
  const db = await getDb();
  // The bundled demo church has no row here. A request naming it must fail loudly
  // rather than fall through to whichever real church happens to be first.
  if (churchId?.trim() === demoChurch.id) return { notFound: churchId };
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  // One church is one tenant, but two churches of a centralized organization are
  // one house with two wings. A signed-in person naming their sister church is
  // still naming a real row here, so the tenant is resolved from the row they
  // asked for rather than refused outright — the permission check in
  // `requirePortalAccess` decides what they may actually do there.
  if (identity.session && !tenantMatches(identity.session.church.id, churchId) && !(await sisterChurch(identity.session.church.id, churchId))) {
    throw new Error("Cross-church access denied.");
  }
  const named = (churchId?.trim() || identity.session?.church.id) ?? undefined;
  if (named) {
    const [row] = await db.select(columns).from(churches).where(eq(churches.id, named)).limit(1);
    return row ? { church: row } : { notFound: named };
  }
  const rows = await db.select(columns).from(churches).orderBy(asc(churches.createdAt)).limit(2);
  if (rows.length > 1) return { ambiguous: true };
  return rows[0] ? { church: rows[0] } : {};
}

/**
 * Is `target` a sister church of `home` — same organization, reachable by it?
 *
 * The coarse check here only establishes that the two churches sit under one
 * organization; whether the person may act in it is answered, per resource, by
 * `requirePortalAccess`. Keeping both here would make every read ask twice.
 */
async function sisterChurch(home: string | null | undefined, target: string | null | undefined): Promise<boolean> {
  if (!home || !target) return false;
  const reach = await organizationReach({ fromChurchId: home, toChurchId: target, resource: "membership" });
  return reach.allowed;
}

/** The same rule for callers that only need the id. */
export async function resolveTenantId(churchId?: string | null): Promise<string | undefined> {
  return (await resolveTenant(churchId)).church?.id;
}

/** One message for every "that record is not yours" case. */
export const otherChurchMessage = "That record belongs to another church.";

export const missingChurchMessage = "Create a church in the platform portal first.";

/** Several churches exist and the request named none, so nothing can be assumed. */
export const chooseChurchMessage = "Pick a church first — more than one church is on this portal.";
