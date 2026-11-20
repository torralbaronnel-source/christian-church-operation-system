import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { accountProfiles, churches, people } from "@/lib/schema";
import { requestIdentity } from "@/lib/auth-session.server";
import { sameOrigin } from "@/lib/auth-directory";
import { getRequest } from "@tanstack/react-start/server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  emptyProfile,
  normalizeAccountDraft,
  validateAccountDraft,
  type AccountDensity,
  type AccountDraft,
  type AccountProfile,
} from "./account-directory";

// Server-only database work for the account area. Like the other modules, a
// missing row is created on first read so a fresh install needs no seeding.
// Never import this from a route or component file.

const PROFILE_ID = "owner";

export type AccountResult<T> = { ok: true; data: T } | { ok: false; error: string };

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (/required|enter|choose|keep|enter a|does not look/.test(message)) {
    return { ok: false, error: message };
  }
  return { ok: false, error: fallback };
}

function toProfile(row: typeof accountProfiles.$inferSelect): AccountProfile {
  const density: AccountDensity = row.density === "compact" ? "compact" : "comfortable";
  return {
    id: row.id,
    fullName: row.fullName,
    jobTitle: row.jobTitle,
    email: row.email,
    phone: row.phone,
    churchName: row.churchName,
    density,
    landingPath: row.landingPath,
    sidebarCollapsed: row.sidebarCollapsed,
    clock24h: row.clock24h,
  };
}

/** The saved profile, created with defaults on first visit. */
export async function getAccountProfile(): Promise<AccountProfile> {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  const profileId = identity.session ? `${identity.session.church.id}:${identity.session.person.id}` : PROFILE_ID;
  const db = await getDb();
  const rows = await db.select().from(accountProfiles).where(eq(accountProfiles.id, profileId)).limit(1);
  const row = rows[0];
  if (row) return identity.session ? { ...toProfile(row), fullName: identity.session.person.fullName, jobTitle: identity.session.person.title, email: identity.session.person.email, churchName: identity.session.church.name } : toProfile(row);

  // Start the name from the church so the card is never blank on a new install.
  const churchRows = await db.select({ name: churches.name }).from(churches).limit(1);
  const seed: AccountDraft = {
    ...emptyProfile,
    fullName: identity.session?.person.fullName ?? emptyProfile.fullName,
    churchName: identity.session?.church.name ?? churchRows[0]?.name ?? null,
  };
  const inserted = await db
    .insert(accountProfiles)
    .values({
      id: profileId,
      workosUserId: identity.session?.person.workosUserId ?? null,
      jobTitle: identity.session?.person.title ?? null,
      email: identity.session?.person.email ?? null,
      fullName: seed.fullName ? seed.fullName : "",
      churchName: seed.churchName ?? null,
      density: seed.density,
      landingPath: seed.landingPath,
      sidebarCollapsed: seed.sidebarCollapsed,
      clock24h: seed.clock24h,
    })
    .returning();
  const saved = inserted[0]; if (!saved) throw new Error("Could not load your account.");
  return toProfile(saved);
}

/** Save the profile details and preferences. Logged, never partially written. */
export async function saveAccountProfile(draft: AccountDraft): Promise<AccountResult<AccountProfile>> {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (!sameOrigin(getRequest())) throw new Error("Same-origin request required.");
  if (identity.session) draft = { ...draft, fullName: identity.session.person.fullName, jobTitle: identity.session.person.title, email: identity.session.person.email, churchName: identity.session.church.name };
  const problem = validateAccountDraft(draft);
  if (problem) return { ok: false, error: problem };
  const clean = normalizeAccountDraft(draft);
  try {
    const db = await getDb();
    const before = await getAccountProfile();
    const rows = await db
      .update(accountProfiles)
      .set({
        fullName: clean.fullName,
        jobTitle: clean.jobTitle,
        email: clean.email,
        phone: clean.phone,
        churchName: clean.churchName,
        density: clean.density,
        landingPath: clean.landingPath,
        sidebarCollapsed: clean.sidebarCollapsed,
        clock24h: clean.clock24h,
      })
      .where(eq(accountProfiles.id, before.id))
      .returning();
    const saved = rows[0]; if (!saved) throw new Error("Could not save your account.");
    const after = toProfile(saved);
    await writeAudit({
      action: "update",
      entity: "account_profile",
      entityId: before.id,
      churchId: identity.session?.church.id,
      actor: identity.session?.person.id ?? "platform-admin",
      summary: `Updated the account for ${after.fullName}`,
      before: {
        fullName: before.fullName,
        jobTitle: before.jobTitle,
        email: before.email,
        density: before.density,
        landingPath: before.landingPath,
      },
      after: {
        fullName: after.fullName,
        jobTitle: after.jobTitle,
        email: after.email,
        density: after.density,
        landingPath: after.landingPath,
      },
    }).catch(() => undefined);
    return { ok: true, data: after };
  } catch (error) {
    return fail(error, "Could not save your account details. Try again.");
  }
}

export { PROFILE_ID };
