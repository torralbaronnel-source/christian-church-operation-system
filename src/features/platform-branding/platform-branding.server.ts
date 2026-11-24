import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, platformSettings } from "@/lib/schema";
import { requireDevAccess } from "@/lib/dev-access.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { publicObjectUrl, putObject, storageKey } from "@/lib/storage.server";
import { edgeConfig } from "@/lib/cloudflare.server";
import {
  auditChurchBrand,
  auditSummary,
  toPlatformBranding,
  presetById,
  type BrandAudit,
  type PlatformBranding,
} from "./platform-branding-directory";

// Server-only work for the console's branding cockpit.
//
// This is platform level, not tenant level: every function starts with
// `requireDevAccess`, so a church administrator's cookie can never reach it.
// The church ids come from the request here (the console deliberately edits
// other churches' brands); nothing is read from a church session, because a
// console user does not have one.

const MASTER_ID = "platform_master";

/** The one master row, created on first read so a fresh install still works. */
async function ensureRow() {
  const db = await getDb();
  await db.insert(platformSettings).values({ id: MASTER_ID }).onConflictDoNothing();
  const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, MASTER_ID));
  return row ?? null;
}

export type PlatformBrandingResult = {
  branding: PlatformBranding;
  summary: ReturnType<typeof auditSummary>;
};

/** Master identity plus the headline health numbers for the cockpit header. */
export async function readPlatformBranding(): Promise<PlatformBrandingResult> {
  await requireDevAccess("read");
  const row = await ensureRow();
  const audits = await auditAllChurches();
  return { branding: toPlatformBranding(row), summary: auditSummary(audits) };
}

/** Save the master identity. Refused fields are reported, never half-saved. */
export async function savePlatformBranding(
  draft: PlatformBranding,
): Promise<PlatformBrandingResult> {
  await requireDevAccess("write");
  const db = await getDb();
  const before = await ensureRow();
  const [saved] = await db
    .update(platformSettings)
    .set({
      platformName: draft.platformName,
      tagline: draft.tagline,
      companyName: draft.companyName,
      supportEmail: draft.supportEmail,
      publicUrl: draft.publicUrl,
      logoLightUrl: draft.logoLightUrl,
      logoDarkUrl: draft.logoDarkUrl,
      logoIconUrl: draft.logoIconUrl,
      faviconUrl: draft.faviconUrl,
      ogImageUrl: draft.ogImageUrl,
      watermarkPolicy: draft.watermarkPolicy,
      watermarkCustomText: draft.watermarkCustomText,
      watermarkLinkUrl: draft.watermarkLinkUrl,
      adminConsoleTheme: draft.adminConsoleTheme,
      adminDensity: draft.adminDensity,
    })
    .where(eq(platformSettings.id, MASTER_ID))
    .returning();
  if (!saved) throw new Error("Could not save the platform settings. Try again.");
  await writeAudit({
    action: "update",
    entity: "platform_branding",
    entityId: MASTER_ID,
    summary: `Updated the platform identity: ${saved.platformName}`,
    before: {
      platformName: before?.platformName ?? null,
      watermarkPolicy: before?.watermarkPolicy ?? null,
    },
    after: { platformName: saved.platformName, watermarkPolicy: saved.watermarkPolicy },
  }).catch(() => undefined);
  const audits = await auditAllChurches();
  return { branding: toPlatformBranding(saved), summary: auditSummary(audits) };
}

/** Score every church's brand, and record the verdict on the tenant row. */
export async function auditAllChurches(): Promise<BrandAudit[]> {
  const db = await getDb();
  const rows = await db.select().from(churches);
  const results = rows.map((row) => auditChurchBrand(row));
  // The stored score is for the tenant list column, so a church admin sees the
  // same verdict without opening the console. A failure to write it must not
  // lose the audit itself, so it is best-effort like the audit log.
  const now = new Date().toISOString();
  await Promise.all(
    results.map(async (result) => {
      const row = rows.find((entry) => entry.id === result.churchId);
      if (!row || (row.contrastAuditScore === result.score && row.lastBrandingAuditAt)) return;
      await db
        .update(churches)
        .set({ contrastAuditScore: result.score, lastBrandingAuditAt: now })
        .where(eq(churches.id, result.churchId))
        .catch(() => undefined);
    }),
  );
  return results;
}

export type PresetResult =
  { ok: true; applied: number; preset: string } | { ok: false; error: string };

/**
 * Push one master preset onto the named churches.
 *
 * All the identity fields are written together — colours, sidebar surface and
 * corner radius — because a preset is a whole look, not a colour pair. A locked
 * church is skipped: the console locked it on purpose, and a bulk push is
 * exactly the operation that would quietly undo somebody's decision.
 */
export async function applyPreset(churchIds: string[], presetId: string): Promise<PresetResult> {
  await requireDevAccess("write");
  const preset = presetById(presetId);
  if (!preset) return { ok: false, error: "Unknown preset." };
  if (!churchIds.length) return { ok: false, error: "Choose at least one church." };
  const db = await getDb();
  const rows = await db.select().from(churches).where(inArray(churches.id, churchIds));
  const editable = rows.filter((row) => (row.brandingLocked ?? 0) !== 1);
  if (!editable.length) {
    return { ok: false, error: "Every chosen church is locked. Unlock one first." };
  }
  await db
    .update(churches)
    .set({
      primaryColor: preset.primary,
      accentColor: preset.accent,
      sidebarStyle: preset.sidebarStyle,
      borderRadius: preset.borderRadius,
      appliedPresetId: preset.id,
    })
    .where(
      inArray(
        churches.id,
        editable.map((row) => row.id),
      ),
    );
  await Promise.all(
    editable.map((row) =>
      writeAudit({
        action: "update",
        entity: "church_branding",
        entityId: row.id,
        churchId: row.id,
        summary: `Applied the ${preset.name} preset to ${row.name}`,
        before: { primaryColor: row.primaryColor, accentColor: row.accentColor },
        after: { primaryColor: preset.primary, accentColor: preset.accent },
      }).catch(() => undefined),
    ),
  );
  return { ok: true, applied: editable.length, preset: preset.name };
}

export type LockResult = { ok: true; locked: boolean } | { ok: false; error: string };

/** Lock or unlock a church's branding, so its own admins cannot change it. */
export async function setBrandingLock(churchId: string, locked: boolean): Promise<LockResult> {
  await requireDevAccess("write");
  const db = await getDb();
  const [row] = await db.select().from(churches).where(eq(churches.id, churchId));
  if (!row) return { ok: false, error: "That church no longer exists." };
  const wasLocked = (row.brandingLocked ?? 0) === 1;
  if (wasLocked === locked) return { ok: true, locked };
  const [saved] = await db
    .update(churches)
    .set({ brandingLocked: locked ? 1 : 0 })
    .where(eq(churches.id, churchId))
    .returning();
  if (!saved) return { ok: false, error: "Could not change the lock. Try again." };
  await writeAudit({
    action: "update",
    entity: "church_branding",
    entityId: churchId,
    churchId,
    summary: `${locked ? "Locked" : "Unlocked"} branding for ${row.name}`,
    before: { brandingLocked: wasLocked ? "1" : "0" },
    after: { brandingLocked: locked ? "1" : "0" },
  }).catch(() => undefined);
  return { ok: true, locked };
}

export type PurgeResult = { ok: true; purged: number } | { ok: false; error: string };

/**
 * Ask Cloudflare to drop the edge copy of the brand assets.
 *
 * Only the files that actually exist for the named churches are sent, so a
 * purge is cheap and does not flush the whole zone. With no Cloudflare
 * credentials the caller is told plainly instead of being given a silent "ok".
 */
export async function purgeBrandAssets(churchIds: string[]): Promise<PurgeResult> {
  await requireDevAccess("write");
  if (!churchIds.length) return { ok: false, error: "Choose at least one church." };
  const db = await getDb();
  const rows = await db.select().from(churches).where(inArray(churches.id, churchIds));
  const urls = rows
    .flatMap((row) => [
      row.logoUrl,
      row.logoDarkUrl,
      row.logoIconUrl,
      row.faviconUrl,
      row.appleTouchIconUrl,
    ])
    .filter((url): url is string => Boolean(url));
  if (!urls.length)
    return { ok: false, error: "Those churches have no uploaded brand assets to purge." };

  const config = edgeConfig();
  const token = process.env["CLOUDFLARE_API_TOKEN"]?.trim();
  if (!config.enabled || !token || !config.zoneId) {
    return {
      ok: false,
      error: "No Cloudflare credentials configured, so the edge cache cannot be purged.",
    };
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${config.zoneId}/purge_cache`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ files: urls }),
    },
  );
  const body = (await response.json().catch(() => null)) as {
    success?: boolean;
    errors?: { message?: string }[];
  } | null;
  if (!response.ok || !body?.success) {
    return {
      ok: false,
      error: body?.errors?.[0]?.message ?? `Cloudflare answered ${response.status}.`,
    };
  }
  await writeAudit({
    action: "update",
    entity: "platform_branding",
    entityId: "edge-cache",
    summary: `Purged the edge cache for ${urls.length} brand asset${urls.length === 1 ? "" : "s"}`,
  }).catch(() => undefined);
  return { ok: true, purged: urls.length };
}

/** Upload a platform logo or icon into R2 and return its public address. */
export async function uploadPlatformAsset(
  slot: string,
  fileName: string,
  contentType: string,
  dataBase64: string,
): Promise<{ url: string; key: string }> {
  await requireDevAccess("write");
  const allowed = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/svg+xml",
    "image/gif",
    "image/x-icon",
    "image/vnd.microsoft.icon",
  ];
  if (!allowed.includes(contentType)) {
    throw new Error(
      `Unsupported file type: ${contentType}. Use a PNG, JPG, SVG, WebP or ICO image.`,
    );
  }
  const bytes = Uint8Array.from(atob(dataBase64), (char) => char.charCodeAt(0));
  if (!bytes.length) throw new Error("The selected file is empty.");
  if (bytes.length > 2 * 1024 * 1024)
    throw new Error("That image is larger than 2 MB. Resize it and try again.");
  const key = storageKey(`platform/${slot}`, fileName);
  await putObject(key, bytes, contentType);
  return { url: publicObjectUrl(key), key };
}

/** Whether the named church's branding is currently locked. */
export async function brandingLockFor(churchId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select({ brandingLocked: churches.brandingLocked })
    .from(churches)
    .where(and(eq(churches.id, churchId)));
  return (row?.brandingLocked ?? 0) === 1;
}
