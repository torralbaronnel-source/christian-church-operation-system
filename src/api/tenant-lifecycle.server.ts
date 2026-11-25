import { Hono } from "hono";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// Tenant lifecycle endpoints, served by `ccos-api`.
//
// These are console-only: every route asks for a platform staff session, and a
// church administrator can never reach them because their cookie is not a
// console cookie. A purge asks the staff role for its strongest permission,
// because it is the one action that cannot be undone.

const purgeInput = z.object({
  confirmSlug: z.string().min(1, "The church address is required."),
  reason: z.string().trim().min(3, "A reason is required.").max(300),
});

export const tenantApi = new Hono();

tenantApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** The full footprint of one church: every table, plus the files it owns. */
tenantApi.post("/:id/manifest", async (c) => {
  await requireDevAccess("read");
  const churchId = c.req.param("id");
  const { tenantManifest } = await import("@/features/tenant-lifecycle/tenant-lifecycle.server");
  return c.json(await tenantManifest(churchId));
});

/** Suspend: shut the church and revoke every live sign-in, deleting nothing. */
tenantApi.post("/:id/suspend", async (c) => {
  const staff = await requireDevAccess("write");
  const { setTenantStatus } = await import("@/features/tenant-lifecycle/tenant-lifecycle.server");
  return c.json(await setTenantStatus(c.req.param("id"), "suspend", staff.fullName ?? staff.id));
});

/** Archive: keep the records, allow reads, refuse every write. */
tenantApi.post("/:id/archive", async (c) => {
  const staff = await requireDevAccess("write");
  const { setTenantStatus } = await import("@/features/tenant-lifecycle/tenant-lifecycle.server");
  return c.json(await setTenantStatus(c.req.param("id"), "archive", staff.fullName ?? staff.id));
});

/** Reactivate: back to normal, with the records that were never touched. */
tenantApi.post("/:id/reactivate", async (c) => {
  const staff = await requireDevAccess("write");
  const { setTenantStatus } = await import("@/features/tenant-lifecycle/tenant-lifecycle.server");
  return c.json(await setTenantStatus(c.req.param("id"), "reactivate", staff.fullName ?? staff.id));
});

/** Purge: delete every row and every file. Refuses unless the address is typed. */
tenantApi.post("/:id/purge", async (c) => {
  const data = purgeInput.parse(await readBody(c));
  const staff = await requireDevAccess("manage-staff");
  const { purgeTenant } = await import("@/features/tenant-lifecycle/tenant-lifecycle.server");
  return c.json(
    await purgeTenant(c.req.param("id"), {
      actor: staff.fullName ?? staff.id,
      confirmSlug: data.confirmSlug,
      reason: data.reason,
    }),
  );
});

tenantApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
