import { Hono } from "hono";
import { z } from "zod";
import { getCookie } from "hono/cookie";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import {
  accessWorkspace,
  createCustomPermission,
  effectivePersonAccess,
  saveAccessRole,
  savePersonAccess,
} from "@/features/permissions/permissions.server";
import {
  createResourceSchema,
  portalActions,
  savePersonAccessSchema,
  saveRoleSchema,
} from "@/features/permissions/permissions-directory";
import { sessionTokenFrom, verifyChurchSession } from "@/lib/auth-session.server";
import { canPlatform } from "@/lib/platform-access";
import { sameOrigin } from "@/lib/auth-directory";
import { readBody } from "./route-helpers";

const unlinkedQuerySchema = z
  .object({ query: z.string().max(120).optional() })
  .catch({ query: "" });

const provisionMemberSchema = z.object({
  memberId: z.string().min(1, "Choose a member from the church CRM."),
  email: z.string().nullish(),
  password: z.string().nullish(),
  roleSlug: z.string().nullish(),
  title: z.string().nullish(),
});

const resetPasswordSchema = z
  .object({ customPassword: z.string().nullish() })
  .catch({ customPassword: null });

// Disable, restore or remove one person's portal access. The action is a closed
// list, so a typo cannot quietly mean "remove".
const portalAccessSchema = z.object({
  action: z.enum(portalActions),
  reason: z.string().max(300).nullish(),
});

export const accessApi = new Hono<{
  Variables: { actor: string; platform: boolean; personId: string };
}>();
// The middleware names the :churchId segment so Hono hands it over here: a bare
// "/*" matcher leaves the parameter undefined and every tenant looks foreign.
accessApi.use("/:churchId/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const targetChurchId = c.req.param("churchId");
  if (c.req.method !== "GET" && !sameOrigin(c.req.raw))
    return c.json({ error: "Request blocked." }, 403);
  const session = await verifyChurchSession(sessionTokenFrom(c.req.raw));
  if (session) {
    // A Platform Owner sits above every tenant, so no tenant boundary applies.
    if (session.isPlatform) {
      if (session.person.platformRole !== "owner")
        return c.json({ error: "Permission denied." }, 403);
      c.set("actor", session.person.id);
      c.set("platform", true);
      c.set("personId", session.person.id);
      return await next();
    }
    if (session.church.id !== targetChurchId)
      return c.json({ error: "Cross-church access denied." }, 403);
    const churchId = session.church.id;
    const personId = session.person.id;
    // Reads need the users-roles grant; a change needs edit on it, which a
    // church administrator holds through the users-roles:edit grant.
    const action = c.req.method === "GET" ? "read" : "edit";
    if (!(await effectivePersonAccess(churchId, personId, "users-roles", action)).allowed)
      return c.json({ error: "Permission denied." }, 403);
    c.set("actor", personId);
    c.set("platform", false);
    c.set("personId", personId);
    return await next();
  }
  const staff = await getDevStaff(getCookie(c, devCookieName));
  if (staff) {
    if (!canPlatform(staff.platformRole, c.req.method === "GET" ? "read" : "write"))
      return c.json({ error: "Permission denied." }, 403);
    c.set("actor", `${staff.fullName} (${staff.id})`);
    c.set("platform", true);
    c.set("personId", staff.id);
    return await next();
  }
  return c.json({ error: "Sign in to manage permissions." }, 401);
});
accessApi.get("/:churchId/access", async (c) =>
  c.json(await accessWorkspace(c.req.param("churchId"), { withSharedRoles: true })),
);

// Credential handover: a CRM member becomes a portal user, and an existing
// person gets a new password set by their admin. Both are writes, so they pass
// the users-roles edit grant the middleware already checked for every non-GET
// request on this sub-app; the church id always comes from that session, never
// from the body.
accessApi.post("/:churchId/access/unlinked-members", async (c) => {
  const parsed = unlinkedQuerySchema.safeParse((await readBody(c)) ?? {});
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid search" }, 400);
  const { listUnlinkedMembers } =
    await import("@/features/access-provisioning/provisioning.server");
  return c.json(await listUnlinkedMembers(c.req.param("churchId"), parsed.data.query ?? ""));
});

accessApi.post("/:churchId/access/provision-member", async (c) => {
  const parsed = provisionMemberSchema.safeParse(await readBody(c));
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid details" }, 400);
  const { provisionMemberAccess } =
    await import("@/features/access-provisioning/provisioning.server");
  return c.json(await provisionMemberAccess(c.req.param("churchId"), parsed.data, c.get("actor")));
});

accessApi.post("/:churchId/access/people/:personId/portal-access", async (c) => {
  const parsed = portalAccessSchema.safeParse(await readBody(c));
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Choose what to do" }, 400);
  const { changePortalAccess } =
    await import("@/features/access-provisioning/portal-access.server");
  const result = await changePortalAccess(
    c.req.param("churchId"),
    c.req.param("personId"),
    parsed.data,
    c.get("actor"),
    c.get("personId"),
  );
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result);
});
accessApi.post("/:churchId/access/people/:personId/reset-password", async (c) => {
  const parsed = resetPasswordSchema.safeParse((await readBody(c)) ?? {});
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid password" }, 400);
  const { resetPersonPassword } =
    await import("@/features/access-provisioning/provisioning.server");
  return c.json(
    await resetPersonPassword(
      c.req.param("churchId"),
      c.req.param("personId"),
      parsed.data.customPassword ?? null,
      c.get("actor"),
    ),
  );
});
// A new granular permission is a change, so it passes the same edit grant the
// middleware already checked for every non-GET request on this sub-app.
accessApi.post("/:churchId/access/resources", async (c) => {
  const parsed = createResourceSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid permission" }, 400);
  const created = await createCustomPermission(
    c.req.param("churchId"),
    parsed.data,
    c.get("actor"),
  );
  return c.json(created);
});
accessApi.post("/:churchId/access/roles", async (c) => {
  const parsed = saveRoleSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid role" }, 400);
  await saveAccessRole(c.req.param("churchId"), parsed.data, c.get("actor"));
  return c.json({ ok: true });
});
accessApi.put("/:churchId/access/people/:personId", async (c) => {
  const parsed = savePersonAccessSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid permissions" }, 400);
  await savePersonAccess(
    c.req.param("churchId"),
    c.req.param("personId"),
    parsed.data,
    c.get("actor"),
  );
  return c.json({ ok: true });
});
accessApi.onError((error, c) =>
  c.json(
    {
      error:
        /not found|another church|already has|Give the permission|no sign-in account|belongs to another|email|password|configured/i.test(
          error.message,
        )
          ? error.message
          : "Could not save permissions. No changes were applied.",
    },
    400,
  ),
);
