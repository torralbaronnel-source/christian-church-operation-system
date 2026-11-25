import { Hono } from "hono";
import { z } from "zod";
import { getCookie } from "hono/cookie";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The account and audit endpoints, served by `ccos-api`.
//
// Transport only. The account draft is validated here and normalized on the
// server (name, title and email always come from the church record); the audit
// trail is read-only and asks for the console sign-in or `users-roles` read.

const draftSchema = z.object({
  fullName: z.string(),
  jobTitle: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  churchName: z.string().nullable().optional(),
  density: z.enum(["comfortable", "compact"]),
  landingPath: z.string().min(1),
  sidebarCollapsed: z.boolean(),
  clock24h: z.boolean(),
  // Older clients do not send these yet, so each one falls back to the default
  // rather than refusing an otherwise valid save.
  themeMode: z.enum(["light", "dark", "system"]).default("light"),
  scannerBeep: z.boolean().default(true),
  lineupAlerts: z.boolean().default(true),
  eventReminders: z.boolean().default(true),
  givingReceipts: z.boolean().default(true),
  emergencyContactName: z.string().nullable().optional(),
  emergencyContactPhone: z.string().nullable().optional(),
});

const churchIdInput = z
  .object({ churchId: z.string().min(1).nullish() })
  .catch({ churchId: undefined });

export const accountApi = new Hono();

accountApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

accountApi.post("/read", async (c) => {
  const { getAccountProfile } = await import("@/features/account/account.server");
  return c.json(await getAccountProfile());
});

accountApi.post("/save", async (c) => {
  const data = draftSchema.parse(await readBody(c));
  const { saveAccountProfile } = await import("@/features/account/account.server");
  return c.json(await saveAccountProfile(data));
});

/**
 * The signed-in person's own photo, sent as base64 because the picker reads it
 * in the browser. The bytes are sniffed on the server, so a renamed executable
 * is refused before it reaches the bucket.
 */
accountApi.post("/avatar/upload", async (c) => {
  const data = z
    .object({
      fileName: z.string().max(200).optional(),
      contentType: z.string().max(120).optional(),
      dataBase64: z.string().min(1, "Choose a photo to upload."),
    })
    .parse((await readBody(c)) ?? {});
  const { saveAccountAvatar } = await import("@/features/account/account.server");
  return c.json(await saveAccountAvatar(data));
});

accountApi.post("/avatar/remove", async (c) => {
  const { removeAccountAvatar } = await import("@/features/account/account.server");
  return c.json(await removeAccountAvatar());
});

/** The signed-in person sets their own presence: active, serving, praying or away. */
accountApi.post("/duty-status", async (c) => {
  const data = z
    .object({ status: z.enum(["active", "in_service", "in_prayer", "off_duty"]) })
    .parse((await readBody(c)) ?? {});
  const { setDutyStatus } = await import("@/features/account/account.server");
  return c.json(await setDutyStatus(data.status));
});

/** The person's own church pass, for the Sunday QR check-in desk. */
accountApi.post("/pass", async (c) => {
  const { getAccountPass } = await import("@/features/account/account.server");
  return c.json(await getAccountPass());
});

/** A signed-in person changes their own password. Verification is server-side. */
accountApi.post("/change-password", async (c) => {
  const data = z
    .object({
      currentPassword: z.string().min(1, "Enter your current password."),
      newPassword: z.string().min(1, "Enter a new password."),
      // Older screens send nothing; signing other devices out is the safe default.
      signOutOthers: z.boolean().default(true),
    })
    .parse(await readBody(c));
  const { changeOwnPassword } = await import("@/features/access-provisioning/provisioning.server");
  return c.json(
    await changeOwnPassword({
      currentPassword: data.currentPassword,
      newPassword: data.newPassword,
      signOutOthers: data.signOutOthers,
      // Cloudflare sets the client address; the fallback covers local dev.
      ip: c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "",
      userAgent: c.req.header("User-Agent") ?? "",
    }),
  );
});

/** The audit trail: console staff see every church, a user only their own. */
accountApi.post("/audit", async (c) => {
  const data = churchIdInput.parse((await readBody(c)) ?? {});
  const { listAuditEntries } = await import("@/features/audit-log/audit.server");
  if (await getDevStaff(getCookie(c, devCookieName)))
    return c.json(await listAuditEntries(300, data.churchId));
  const access = await requirePortalAccess(data.churchId, "users-roles", "read");
  return c.json(await listAuditEntries(300, access.churchId));
});

accountApi.post("/audit-entity", async (c) => {
  const data = z
    .object({
      entityId: z.string().min(1, "Choose a record."),
      churchId: z.string().min(1).nullish(),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "users-roles", "read");
  const { listAuditEntries } = await import("@/features/audit-log/audit.server");
  const all = await listAuditEntries(500, access.churchId);
  return c.json(all.filter((entry) => entry.entityId === data.entityId));
});

accountApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

// The baseline role seed. Writes to a church's role table, so it needs the
// console sign-in, exactly as the app's own wrapper did.
export const rolesApi = new Hono();

rolesApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

rolesApi.post("/provision", async (c) => {
  const data = z
    .object({ churchId: z.string().min(1, "Choose a church.") })
    .parse(await readBody(c));
  const { getDevStaff } = await import("@/lib/dev-access.server");
  if (!(await getDevStaff(getCookie(c, devCookieName))))
    throw new Error("Platform staff sign-in required.");
  const { provisionDefaultRoles } = await import("@/features/permissions/default-roles.server");
  return c.json(await provisionDefaultRoles(data.churchId));
});

rolesApi.post("/missing", async (c) => {
  const data = z
    .object({ churchId: z.string().min(1, "Choose a church.") })
    .parse(await readBody(c));
  const { getDevStaff } = await import("@/lib/dev-access.server");
  if (!(await getDevStaff(getCookie(c, devCookieName))))
    throw new Error("Platform staff sign-in required.");
  const { missingDefaultRoles } = await import("@/features/permissions/default-roles.server");
  return c.json(await missingDefaultRoles(data.churchId));
});

rolesApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
