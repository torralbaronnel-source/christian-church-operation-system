import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches } from "@/lib/schema";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { publicObjectUrl, putObject, storageKey } from "@/lib/storage.server";
import { toBranding, normalizeTerminology, type BrandingDraft, type ChurchBranding } from "./branding-directory";

// Server-only branding work. Never import this from a route or component file.
//
// A church may only read and write its OWN branding: the church id comes from
// the session through `requirePortalAccess`, never from the request, so a
// crafted call cannot repaint another tenant's portal.

export type BrandingResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Branding is its own grant, so a media or communications team can be trusted
 * with the church's appearance without being handed full settings. A church
 * that has only ever granted `settings` still works: that is the fallback.
 *
 * Only a missing grant falls back. A sign-in or cross-church refusal is thrown
 * on unchanged, so a real refusal never turns into a second attempt.
 */
async function requireBrandingAccess(churchId: string | null | undefined, action: "read" | "write") {
  try {
    return await requirePortalAccess(churchId, "branding", action);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Permission denied.") throw error;
    return await requirePortalAccess(churchId, "settings", action);
  }
}

/** The church's saved brand, or its starter brand when nothing is saved yet. */
export async function getBranding(churchId: string | null | undefined): Promise<ChurchBranding> {
  const access = await requireBrandingAccess(churchId, "read");
  const db = await getDb();
  const [row] = await db.select().from(churches).where(eq(churches.id, access.churchId));
  if (!row) throw new Error("That church no longer exists.");
  return toBranding(row);
}

/** Save the branding. Every field is validated before a single row is written. */
export async function saveBranding(churchId: string | null | undefined, draft: BrandingDraft): Promise<BrandingResult<ChurchBranding>> {
  const access = await requireBrandingAccess(churchId, "write");
  const db = await getDb();
  const [before] = await db.select().from(churches).where(eq(churches.id, access.churchId));
  if (!before) return { ok: false, error: "That church no longer exists." };
  // The platform may lock a tenant's brand so a template it set cannot be
  // repainted locally. Refusing here is the enforcement — a greyed-out button
  // in the browser is only advice.
  if (before.brandingLocked === 1) {
    return {
      ok: false,
      error: "Your church's branding is locked by the platform. Ask platform support to unlock it.",
    };
  }
  try {
    const terminology = normalizeTerminology(draft.terminology);
    const [saved] = await db
      .update(churches)
      .set({
        name: draft.name,
        tagline: draft.tagline,
        logoUrl: draft.logoUrl,
        logoDarkUrl: draft.logoDarkUrl,
        logoIconUrl: draft.logoIconUrl,
        faviconUrl: draft.faviconUrl,
        appleTouchIconUrl: draft.appleTouchIconUrl,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        sidebarStyle: draft.sidebarStyle,
        borderRadius: draft.borderRadius,
        terminologyConfig: JSON.stringify(terminology),
      })
      .where(and(eq(churches.id, access.churchId)))
      .returning();
    if (!saved) return { ok: false, error: "Could not save the branding. Try again." };
    await writeAudit({
      action: "update",
      entity: "church_branding",
      entityId: saved.id,
      churchId: saved.id,
      actor: access.person?.id ?? "platform-admin",
      summary: `Updated the brand and appearance of ${saved.name}`,
      before: { name: before.name, primaryColor: before.primaryColor, accentColor: before.accentColor, sidebarStyle: before.sidebarStyle },
      after: { name: saved.name, primaryColor: saved.primaryColor, accentColor: saved.accentColor, sidebarStyle: saved.sidebarStyle },
    }).catch(() => undefined);
    return { ok: true, data: toBranding(saved) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/required|choose|pick|must start|larger|unsupported/i.test(message)) return { ok: false, error: message };
    return { ok: false, error: "Could not save the branding. Try again." };
  }
}

const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/gif", "image/x-icon", "image/vnd.microsoft.icon"];
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Put a brand image in the R2 bucket and return its public address.
 * The file lands under `branding/<slot>/`, so one church's logo can never
 * overwrite another's — the key carries the church id.
 */
export async function uploadBrandImage(
  churchId: string | null | undefined,
  slot: string,
  fileName: string,
  contentType: string,
  dataBase64: string,
): Promise<{ url: string; key: string }> {
  const access = await requireBrandingAccess(churchId, "write");
  const db = await getDb();
  const [row] = await db.select({ locked: churches.brandingLocked }).from(churches).where(eq(churches.id, access.churchId));
  // A locked brand cannot gain new files either: a fresh logo would repaint the
  // portal just as much as a new colour would.
  if ((row?.locked ?? 0) === 1) throw new Error("Your church's branding is locked by the platform. Ask platform support to unlock it.");
  if (!imageTypes.includes(contentType)) throw new Error(`Unsupported file type: ${contentType}. Use a PNG, JPG, SVG, WebP or ICO image.`);
  const bytes = Uint8Array.from(atob(dataBase64), (char) => char.charCodeAt(0));
  if (!bytes.length) throw new Error("The selected file is empty.");
  if (bytes.length > MAX_BYTES) throw new Error("That image is larger than 2 MB. Resize it and try again.");
  const key = storageKey(`branding/${access.churchId}/${slot}`, fileName);
  await putObject(key, bytes, contentType);
  return { url: publicObjectUrl(key), key };
}
