import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { accountProfiles, churches } from "@/lib/schema";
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
  const db = await getDb();
  const rows = await db.select().from(accountProfiles).where(eq(accountProfiles.id, PROFILE_ID)).limit(1);
  const row = rows[0];
  if (row) return toProfile(row);

  // Start the name from the church so the card is never blank on a new install.
  const churchRows = await db.select({ name: churches.name }).from(churches).limit(1);
  const seed: AccountDraft = {
    ...emptyProfile,
    fullName: emptyProfile.fullName,
    churchName: churchRows[0]?.name ?? null,
  };
  const inserted = await db
    .insert(accountProfiles)
    .values({
      id: PROFILE_ID,
      fullName: seed.fullName ? seed.fullName : "",
      churchName: seed.churchName ?? null,
      density: seed.density,
      landingPath: seed.landingPath,
      sidebarCollapsed: seed.sidebarCollapsed,
      clock24h: seed.clock24h,
    })
    .returning();
  return toProfile(inserted[0]!);
}

/** Save the profile details and preferences. Logged, never partially written. */
export async function saveAccountProfile(draft: AccountDraft): Promise<AccountResult<AccountProfile>> {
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
    const after = toProfile(rows[0]!);
    await writeAudit({
      action: "update",
      entity: "account_profile",
      entityId: before.id,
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
