import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";
import { accessWorkspace, effectivePersonAccess, saveAccessRole, savePersonAccess } from "@/features/permissions/permissions.server";
import { savePersonAccessSchema, saveRoleSchema } from "@/features/permissions/permissions-directory";
import { sessionCookieName, verifyChurchSession } from "@/lib/auth-session.server";
import { sameOrigin } from "@/lib/auth-directory";

export const accessApi = new Hono<{ Variables: { actor: string; platform: boolean; personId: string } }>();
accessApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (c.req.method !== "GET" && !sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const session = await verifyChurchSession(getCookie(c, sessionCookieName));
  if (session) {
    if (session.church.id !== c.req.param("churchId")) return c.json({ error: "Cross-church access denied." }, 403);
    // A Platform Owner holds no tenant role row, so the tenant grant check
    // cannot answer for them: they read the matrix, and still cannot change it.
    if (session.isPlatform) {
      if (session.person.platformRole !== "owner") return c.json({ error: "Permission denied." }, 403);
      if (c.req.method !== "GET") return c.json({ error: "Permission changes require the developer console." }, 403);
      c.set("actor", session.person.id); c.set("platform", true); c.set("personId", session.person.id);
      return await next();
    }
    if (!(await effectivePersonAccess(session.church.id, session.person.id, "users-roles", "read")).allowed) return c.json({ error: "Permission denied." }, 403);
    if (c.req.method !== "GET") return c.json({ error: "Permission changes require the developer console." }, 403);
    c.set("actor", session.person.id); c.set("platform", false); c.set("personId", session.person.id);
    return await next();
  }
  if (await hasDevSession(getCookie(c, devCookieName))) { c.set("actor", "platform-admin"); c.set("platform", true); return await next(); }
  return c.json({ error: "Sign in to manage permissions." }, 401);
});
accessApi.get("/:churchId/access", async c => c.json(await accessWorkspace(c.req.param("churchId"))));
accessApi.post("/:churchId/access/roles", async c => {
  const parsed = saveRoleSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid role" }, 400);
  await saveAccessRole(c.req.param("churchId"), parsed.data, c.get("actor"));
  return c.json({ ok: true });
});
accessApi.put("/:churchId/access/people/:personId", async c => {
  const parsed = savePersonAccessSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid permissions" }, 400);
  await savePersonAccess(c.req.param("churchId"), c.req.param("personId"), parsed.data, c.get("actor"));
  return c.json({ ok: true });
});
accessApi.onError((error, c) => c.json({ error: error.message.includes("not found") || error.message.includes("another church") ? error.message : "Could not save permissions. No changes were applied." }, 400));
