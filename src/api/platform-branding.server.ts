import { Hono } from "hono";
import { z } from "zod";
import {
  applyPreset,
  auditAllChurches,
  purgeBrandAssets,
  readPlatformBranding,
  savePlatformBranding,
  setBrandingLock,
  uploadPlatformAsset,
} from "@/features/platform-branding/platform-branding.server";
import {
  auditSummary,
  defaultPlatformBranding,
} from "@/features/platform-branding/platform-branding-directory";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The platform-branding endpoints, served by the `ccos-api` worker.
//
// All seven sit behind `requireDevAccess` inside their server functions, so a
// church cookie cannot reach them. The church ids a console user names are
// deliberate: this console edits other tenants by design, and the guard above
// is what makes that safe.
const ids = z.array(z.string().min(1)).min(1, "Choose at least one church.");

const saveInput = z.object({
  branding: z.object({
    platformName: z.string().trim().min(1, "The platform name is required.").max(60),
    tagline: z.string().trim().max(160).nullable(),
    companyName: z.string().trim().max(120).nullable(),
    supportEmail: z.string().trim().email("Enter a valid support email.").nullable(),
    publicUrl: z.string().trim().url("Enter a valid public address.").nullable(),
    logoLightUrl: z.string().trim().max(1000).nullable(),
    logoDarkUrl: z.string().trim().max(1000).nullable(),
    logoIconUrl: z.string().trim().max(1000).nullable(),
    faviconUrl: z.string().trim().max(1000).nullable(),
    ogImageUrl: z.string().trim().max(1000).nullable(),
    watermarkPolicy: z.enum(["forced_visible", "tenant_toggleable", "forced_hidden"]),
    watermarkCustomText: z.string().trim().max(80).nullable(),
    watermarkLinkUrl: z.string().trim().max(300).nullable(),
    adminConsoleTheme: z.enum(["slate", "cyber", "nord", "high_contrast"]),
    adminDensity: z.enum(["compact", "standard"]),
  }),
});

const presetInput = z.object({ churchIds: ids, presetId: z.string().trim().min(1) });
const lockInput = z.object({ churchId: z.string().trim().min(1), locked: z.boolean() });
const purgeInput = z.object({ churchIds: ids });
const uploadInput = z.object({
  slot: z.enum(["logo", "logoDark", "logoIcon", "favicon", "og"]),
  fileName: z.string().trim().min(1).max(160),
  contentType: z.string().trim().min(1),
  dataBase64: z.string().min(1),
});

export const platformBrandingApi = new Hono();

platformBrandingApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  // The guard runs before any schema check, so an anonymous caller is told
  // "sign in" rather than handed a validation message about fields they have
  // no business filling in. `/defaults` is the one public path: it returns the
  // starter values and touches nothing.
  if (!c.req.path.endsWith("/defaults"))
    await requireDevAccess(c.req.method === "GET" ? "read" : "write");
  await next();
});

/** Master identity plus the headline audit numbers. */
platformBrandingApi.post("/read", async (c) => c.json(await readPlatformBranding()));

/** Save the master identity. */
platformBrandingApi.put("/save", async (c) => {
  const parsed = saveInput.safeParse(await readBody(c));
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Check the platform settings and try again.",
    );
  }
  return c.json(await savePlatformBranding(parsed.data.branding));
});

/** Score every church's brand, and store the verdict on each tenant row. */
platformBrandingApi.get("/audit-all", async (c) => {
  const results = await auditAllChurches();
  return c.json({
    ok: true,
    timestamp: new Date().toISOString(),
    summary: auditSummary(results),
    results,
  });
});

/** Push one master preset onto the named churches. */
platformBrandingApi.post("/apply-preset", async (c) => {
  const parsed = presetInput.safeParse(await readBody(c));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Choose a preset and a church.");
  }
  return c.json(await applyPreset(parsed.data.churchIds, parsed.data.presetId));
});

/** Drop the edge copy of the chosen churches' brand assets. */
platformBrandingApi.post("/purge-cache", async (c) => {
  const parsed = purgeInput.safeParse(await readBody(c));
  if (!parsed.success)
    throw new Error(parsed.error.issues[0]?.message ?? "Choose at least one church.");
  return c.json(await purgeBrandAssets(parsed.data.churchIds));
});

/** Lock or unlock a church's branding for that church's own admins. */
platformBrandingApi.put("/lock-tenant", async (c) => {
  const parsed = lockInput.safeParse(await readBody(c));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Choose a church.");
  return c.json(await setBrandingLock(parsed.data.churchId, parsed.data.locked));
});

/** Upload a platform logo or icon into R2. */
platformBrandingApi.post("/upload", async (c) => {
  const parsed = uploadInput.safeParse(await readBody(c));
  if (!parsed.success)
    throw new Error(parsed.error.issues[0]?.message ?? "Choose a file to upload.");
  const { slot, fileName, contentType, dataBase64 } = parsed.data;
  return c.json(await uploadPlatformAsset(slot, fileName, contentType, dataBase64));
});

/** The defaults, so the screen can offer "reset to standard" without guessing. */
platformBrandingApi.get("/defaults", async (c) => c.json(defaultPlatformBranding));

platformBrandingApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
