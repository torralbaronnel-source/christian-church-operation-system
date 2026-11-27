import { Hono } from "hono";
import { z } from "zod";
import { getCookie } from "hono/cookie";
import { writeAudit } from "@/features/audit-log/audit.server";
import { devCookieName, getDevStaff, requireDevAccess } from "@/lib/dev-access.server";
import type { PlatformStaff } from "@/lib/platform-access";
import type { ChurchChange, ChurchResult } from "@/lib/churches.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The developer-console endpoints, served by `ccos-api`.
//
// Everything here asks for a platform staff session (`requireDevAccess`), which
// is separate from a church session — a church administrator can never reach
// these, because their cookie is not a console cookie.

const adminInput = z.object({
  fullName: z.string().trim().min(1, "Admin name is required."),
  email: z.string().trim().email("Enter a valid admin email."),
  title: z.string().trim().default("Church Administrator"),
});

const createInput = z.object({
  name: z.string().trim().min(1, "Church name is required."),
  slug: z.string(),
  legalName: z.string().optional(),
  country: z.string().optional(),
  enabledModules: z.array(z.string()).default([]),
  admin: adminInput.optional(),
});

const updateInput = z.object({
  id: z.string().min(1, "Choose a church."),
  changes: z.object({
    name: z.string().optional(),
    customDomain: z.string().nullable().optional(),
    faviconUrl: z.string().nullable().optional(),
    logoUrl: z.string().nullable().optional(),
    primaryColor: z.string().optional(),
    accentColor: z.string().optional(),
    enabledModules: z.array(z.string()).optional(),
    welcomeMessage: z.string().nullable().optional(),
    serviceTimes: z
      .array(z.object({ label: z.string().trim().min(1), time: z.string().trim().min(1) }))
      .optional(),
    campusAddress: z.string().nullable().optional(),
    contactPhone: z.string().nullable().optional(),
    givingUrl: z.string().nullable().optional(),
    status: z.enum(["active", "pending", "suspended"]).optional(),
  }),
});

const imageTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "image/gif",
  "image/x-icon",
  "image/vnd.microsoft.icon",
];
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export const platformApi = new Hono();

platformApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** Who is signed in to the console, if anyone. */
platformApi.get("/access", async (c) => {
  const staff: PlatformStaff | null = await getDevStaff(getCookie(c, devCookieName));
  return c.json({ enforced: true, authenticated: Boolean(staff), staff });
});

platformApi.post("/churches/list", async (c) => {
  await requireDevAccess("read");
  const { listChurches } = await import("@/lib/churches.server");
  return c.json(await listChurches());
});

platformApi.post("/churches/create", async (c) => {
  const data = createInput.parse(await readBody(c));
  await requireDevAccess();
  const { createChurch } = await import("@/lib/churches.server");
  return c.json(await auditChurch(await createChurch(data), "create", "Provisioned church"));
});

platformApi.post("/churches/update", async (c) => {
  const data = updateInput.parse(await readBody(c));
  await requireDevAccess();
  const { updateChurch } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await updateChurch(data.id, data.changes as ChurchChange),
      "update",
      "Updated church settings",
    ),
  );
});

platformApi.post("/churches/invite-admin", async (c) => {
  const data = z
    .object({ churchId: z.string().min(1, "Choose a church."), admin: adminInput })
    .parse(await readBody(c));
  await requireDevAccess();
  const { inviteChurchAdmin } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await inviteChurchAdmin(data.churchId, data.admin),
      "create",
      "Invited church administrator",
    ),
  );
});

const adminStatuses = ["invited", "pending", "active", "revoked", "locked"] as const;

/** Edit one admin across the admin row, the portal row, the roll and WorkOS. */
platformApi.post("/churches/update-admin", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
      fullName: z.string().trim().min(2, "Enter the admin's full name.").max(120),
      email: z.string().trim().min(3, "Enter their email address.").max(200),
      // null clears the number or the photo; leaving the key out keeps it.
      phone: z.string().trim().max(40).nullish(),
      title: z.string().trim().min(1, "Enter their seat or title.").max(80),
      status: z.enum(adminStatuses),
      avatarUrl: z.string().trim().max(400).nullish(),
    })
    .parse(await readBody(c));
  await requireDevAccess();
  const { updateTenantAdmin } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await updateTenantAdmin(data.churchId, data.adminId, {
        fullName: data.fullName,
        email: data.email,
        phone: data.phone ?? null,
        title: data.title,
        status: data.status,
        avatarUrl: data.avatarUrl === null ? null : (data.avatarUrl ?? undefined),
      }),
      "update",
      "Updated church admin",
    ),
  );
});

/** Set an admin's password directly through WorkOS, with no invitation email. */
platformApi.post("/churches/set-admin-password", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
      password: z.string().min(8, "Use at least 8 characters for the password.").max(200),
    })
    .parse(await readBody(c));
  await requireDevAccess();
  const { setTenantAdminPassword } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await setTenantAdminPassword(data.churchId, data.adminId, data.password),
      "update",
      // The password itself is never written to the audit trail.
      "Set church admin password",
    ),
  );
});

/** Reconcile every admin of a church onto its member roll. */
platformApi.post("/churches/sync-admin-members", async (c) => {
  const data = z
    .object({ churchId: z.string().min(1, "Choose a church.") })
    .parse(await readBody(c));
  await requireDevAccess();
  const { syncAdminsIntoMemberRoll } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await syncAdminsIntoMemberRoll(data.churchId),
      "update",
      "Enrolled church admins on the member roll",
    ),
  );
});

/**
 * Lock or unlock one church seat.
 *
 * Real, not a label: the seat's portal row is written too, so the sign-in list
 * stops offering this church and any live session dies on its next request. The
 * login itself is untouched and still opens every other church.
 */
platformApi.post("/churches/lock-admin", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
      locked: z.boolean(),
    })
    .parse(await readBody(c));
  await requireDevAccess("write");
  const { setTenantAdminLock } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await setTenantAdminLock(data.churchId, data.adminId, data.locked),
      "update",
      data.locked ? "Locked a church admin seat" : "Unlocked a church admin seat",
    ),
  );
});

/**
 * Remove one admin seat from one church.
 *
 * Not a WorkOS deletion: the address is a platform-wide login and may run other
 * churches. The seat goes, the login stays, and the audit line names both.
 */
platformApi.post("/churches/remove-admin", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
    })
    .parse(await readBody(c));
  await requireDevAccess("write");
  const { removeTenantAdmin } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(await removeTenantAdmin(data.churchId, data.adminId), "update", "Removed a church admin seat"),
  );
});

/** Generate a password, set it in WorkOS and mail it to the admin, in one press. */
platformApi.post("/churches/reset-admin-password", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
    })
    .parse(await readBody(c));
  await requireDevAccess("write");
  const { resetTenantAdminPassword } = await import("@/lib/churches.server");
  const { getDevStaff } = await import("@/lib/dev-access.server");
  const staff = await getDevStaff();
  return c.json(
    await auditChurch(
      await resetTenantAdminPassword(
        data.churchId,
        data.adminId,
        staff?.fullName ?? "a platform operator",
      ),
      "update",
      // The password itself is never written to the audit trail.
      "Generated and emailed a church admin password",
    ),
  );
});

/** Point one admin seat at the login that is kept, so one password opens every church. */
platformApi.post("/churches/link-admin-identity", async (c) => {
  const data = z
    .object({
      churchId: z.string().min(1, "Choose a church."),
      adminId: z.string().min(1, "Choose an admin."),
      workosUserId: z.string().trim().min(1, "Choose the login to keep."),
    })
    .parse(await readBody(c));
  await requireDevAccess("write");
  const { linkTenantAdminIdentity } = await import("@/lib/churches.server");
  return c.json(
    await auditChurch(
      await linkTenantAdminIdentity(data.churchId, data.adminId, data.workosUserId),
      "update",
      "Linked a church admin seat to one login",
    ),
  );
});

platformApi.post("/churches/check-domain", async (c) => {
  const data = z.object({ id: z.string().min(1, "Choose a church.") }).parse(await readBody(c));
  await requireDevAccess();
  const { checkChurchDomain } = await import("@/lib/church-domains.server");
  return c.json(
    await auditChurch(await checkChurchDomain(data.id), "update", "Checked church domain"),
  );
});

/** Upload a church logo or favicon to R2 and return its public URL. */
platformApi.post("/churches/upload-brand", async (c) => {
  const data = z
    .object({
      fileName: z.string().trim().min(1).max(160),
      contentType: z.string().trim().min(1),
      dataBase64: z.string().min(1),
      kind: z.enum(["logo", "favicon"]),
    })
    .parse(await readBody(c));
  await requireDevAccess();
  if (!imageTypes.includes(data.contentType)) {
    throw new Error(
      `Unsupported file type: ${data.contentType}. Use a PNG, JPG, SVG, WebP or ICO image.`,
    );
  }
  const bytes = Uint8Array.from(atob(data.dataBase64), (char) => char.charCodeAt(0));
  if (!bytes.length) throw new Error("The selected file is empty.");
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error("That image is larger than 2 MB. Resize it and try again.");
  }
  const { publicObjectUrl, putObject, storageKey } = await import("@/lib/storage.server");
  const key = storageKey(`branding/${data.kind}`, data.fileName);
  await putObject(key, bytes, data.contentType);
  return c.json({ url: publicObjectUrl(key), key });
});

/** Provider mode, edge target and what DNS currently says — for the Domain tab. */
platformApi.post("/churches/domain-report", async (c) => {
  const data = z.object({ id: z.string().min(1, "Choose a church.") }).parse(await readBody(c));
  await requireDevAccess("read");
  const { domainReportFor } = await import("@/lib/church-domains.server");
  return c.json(await domainReportFor(data.id));
});

platformApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

async function auditChurch(
  result: ChurchResult,
  action: "create" | "update",
  summary: string,
): Promise<ChurchResult> {
  if (result.ok) {
    await writeAudit({
      action,
      entity: "church",
      entityId: result.church.id,
      churchId: result.church.id,
      summary: `${summary}: ${result.church.name}`,
    }).catch(() => undefined);
  }
  return result;
}
