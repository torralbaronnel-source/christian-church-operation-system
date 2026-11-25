import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { accountProfiles, churchMembers, churches, people } from "@/lib/schema";
import { requestIdentity } from "@/lib/auth-session.server";
import { sameOrigin } from "@/lib/auth-directory";
import { getRequest } from "@tanstack/react-start/server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { putObject, publicObjectUrl, storageKey } from "@/lib/storage.server";
import {
  avatarFolder,
  dutyStatuses,
  sniffImageType,
  validateAvatarFile,
  type AccountPass,
  type DutyStatus,
  type ThemeMode,
} from "./account-directory";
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
  const themeMode: ThemeMode = row.themeMode === "dark" || row.themeMode === "system" ? row.themeMode : "light";
  // An unknown status (an older row, or a value typed by hand) reads as active
  // rather than leaving the card with a dot and no meaning.
  const dutyStatus: DutyStatus = dutyStatuses.includes(row.dutyStatus as DutyStatus)
    ? (row.dutyStatus as DutyStatus)
    : "active";
  return {
    id: row.id,
    fullName: row.fullName,
    jobTitle: row.jobTitle,
    email: row.email,
    phone: row.phone,
    churchName: row.churchName,
    avatarUrl: row.avatarUrl,
    density,
    landingPath: row.landingPath,
    sidebarCollapsed: row.sidebarCollapsed,
    clock24h: row.clock24h,
    themeMode,
    dutyStatus,
    scannerBeep: row.scannerBeep,
    lineupAlerts: row.lineupAlerts,
    eventReminders: row.eventReminders,
    givingReceipts: row.givingReceipts,
    emergencyContactName: row.emergencyContactName,
    emergencyContactPhone: row.emergencyContactPhone,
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
        themeMode: clean.themeMode,
        scannerBeep: clean.scannerBeep,
        lineupAlerts: clean.lineupAlerts,
        eventReminders: clean.eventReminders,
        givingReceipts: clean.givingReceipts,
        emergencyContactName: clean.emergencyContactName,
        emergencyContactPhone: clean.emergencyContactPhone,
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

/** The church's slug, which names its folder inside the photo bucket. */
async function churchSlugFor(churchId: string | undefined): Promise<string> {
  if (!churchId) return "platform";
  const db = await getDb();
  const rows = await db.select({ slug: churches.slug }).from(churches).where(eq(churches.id, churchId)).limit(1);
  return rows[0]?.slug ?? "unassigned";
}

/** Decode what the browser sent, trusting nothing about the result yet. */
function decodePhoto(value: string): Uint8Array | null {
  const data = value.replace(/^data:[^;]+;base64,/, "").trim();
  if (!data) return null;
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

/** A storage problem is a setup problem, so it gets its own plain sentence. */
function photoStorageProblem(error: unknown): { ok: false; error: string } {
  return { ok: false, error: "Photo storage is not ready yet. Ask your platform administrator to finish the storage setup." };
}

export type AvatarUpload = {
  fileName?: string | undefined;
  contentType?: string | undefined;
  dataBase64: string;
};

/**
 * Save the signed-in person's own photo.
 *
 * The church slug comes from the session, never from the request, so one church
 * can never write into another church's folder. The bytes decide the file type.
 */
export async function saveAccountAvatar(input: AvatarUpload): Promise<AccountResult<AccountProfile>> {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (!sameOrigin(getRequest())) throw new Error("Same-origin request required.");

  const bytes = decodePhoto(input.dataBase64 ?? "");
  if (!bytes) return { ok: false, error: "Choose a photo to upload." };
  const contentType = sniffImageType(bytes);
  if (!contentType) return { ok: false, error: "Choose a PNG, JPG or WebP photo." };
  const problem = validateAvatarFile({ type: contentType, size: bytes.byteLength });
  if (problem) return { ok: false, error: problem };

  try {
    const slug = await churchSlugFor(identity.session?.person.churchId);
    const key = storageKey(avatarFolder(slug), input.fileName ?? "profile-photo");
    await putObject(key, bytes, contentType);
    const avatarUrl = publicObjectUrl(key);

    const db = await getDb();
    const before = await getAccountProfile();
    await db.update(accountProfiles).set({ avatarUrl }).where(eq(accountProfiles.id, before.id));
    if (identity.session) {
      const person = identity.session.person;
      await db.update(people).set({ avatarUrl }).where(eq(people.id, person.id));
      if (person.email) {
        await db
          .update(churchMembers)
          .set({ avatarUrl })
          .where(and(eq(churchMembers.churchId, person.churchId), eq(churchMembers.email, person.email)));
      }
    }
    await writeAudit({
      action: "update",
      entity: "account_profile",
      entityId: before.id,
      churchId: identity.session?.church.id,
      actor: identity.session?.person.id ?? "platform-admin",
      summary: `Updated the profile picture for ${before.fullName || "a signed-in user"}`,
      before: { avatarUrl: before.avatarUrl },
      after: { avatarUrl },
    }).catch(() => undefined);
    return { ok: true, data: await getAccountProfile() };
  } catch (error) {
    if (/storage|R2_|public url/i.test(error instanceof Error ? error.message : String(error))) return photoStorageProblem(error);
    return fail(error, "Could not save your photo. Try again in a moment.");
  }
}

/** Take the photo away again, so the card falls back to initials. */
export async function removeAccountAvatar(): Promise<AccountResult<AccountProfile>> {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (!sameOrigin(getRequest())) throw new Error("Same-origin request required.");
  try {
    const db = await getDb();
    const before = await getAccountProfile();
    await db.update(accountProfiles).set({ avatarUrl: null }).where(eq(accountProfiles.id, before.id));
    if (identity.session) {
      const person = identity.session.person;
      await db.update(people).set({ avatarUrl: null }).where(eq(people.id, person.id));
      if (person.email) {
        await db
          .update(churchMembers)
          .set({ avatarUrl: null })
          .where(and(eq(churchMembers.churchId, person.churchId), eq(churchMembers.email, person.email)));
      }
    }
    await writeAudit({
      action: "update",
      entity: "account_profile",
      entityId: before.id,
      churchId: identity.session?.church.id,
      actor: identity.session?.person.id ?? "platform-admin",
      summary: `Removed the profile picture for ${before.fullName || "a signed-in user"}`,
      before: { avatarUrl: before.avatarUrl },
      after: { avatarUrl: null },
    }).catch(() => undefined);
    return { ok: true, data: await getAccountProfile() };
  } catch (error) {
    return fail(error, "Could not remove your photo. Try again in a moment.");
  }
}

/**
 * Set the signed-in person's own presence.
 *
 * This is a personal toggle, not a permission, so it only ever writes the
 * caller's own row — the profile id is derived from the session.
 */
export async function setDutyStatus(status: string): Promise<AccountResult<AccountProfile>> {
  const identity = await requestIdentity();
  if (!identity.session && !identity.developer) throw new Error("Sign in required.");
  if (!sameOrigin(getRequest())) throw new Error("Same-origin request required.");
  if (!dutyStatuses.includes(status as DutyStatus)) return { ok: false, error: "Choose one of the listed presence settings." };
  try {
    const db = await getDb();
    const before = await getAccountProfile();
    await db
      .update(accountProfiles)
      .set({ dutyStatus: status })
      .where(eq(accountProfiles.id, before.id));
    return { ok: true, data: await getAccountProfile() };
  } catch (error) {
    return fail(error, "Could not change your presence. Try again in a moment.");
  }
}

/**
 * The signed-in person's church pass: their permanent member number, which the
 * attendance desk already reads out of a scanned QR code.
 *
 * The member record is found through the session's own church and email — never
 * from a value sent by the browser — so a login can only ever fetch its own
 * pass. No linked member record means no pass, which is normal for a platform
 * operator who never joined a church roll.
 */
export async function getAccountPass(): Promise<AccountPass | null> {
  const identity = await requestIdentity();
  // No church session is not an error worth a red box in the dialog: a platform
  // operator, or a session still being handed over, simply has no pass to show.
  if (!identity.session) return null;
  const person = identity.session.person;
  const email = person.email?.trim().toLowerCase();
  if (!email) return null;
  const db = await getDb();
  const rows = await db
    .select({
      memberNo: churchMembers.permanentMemberNo,
      title: churchMembers.title,
      firstName: churchMembers.firstName,
      lastName: churchMembers.lastName,
      ministry: churchMembers.ministry,
    })
    .from(churchMembers)
    .where(
      and(
        eq(churchMembers.churchId, person.churchId),
        // People type their email with whatever casing they like, and the CRM
        // record is typed by someone else. Match on the trimmed, lowercased
        // value so "Pastor@Church.org" still finds "pastor@church.org".
        sql`lower(trim(${churchMembers.email})) = ${email}`,
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const fullName = [row.title, row.firstName, row.lastName].map((part) => part?.trim()).filter(Boolean).join(" ");
  return {
    memberNo: row.memberNo,
    fullName,
    churchName: identity.session.church.name,
    ministry: row.ministry,
  };
}

export { PROFILE_ID };
