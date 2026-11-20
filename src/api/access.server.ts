import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { and, eq } from "drizzle-orm";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";
import { getDb } from "@/lib/db.server";
import { people } from "@/lib/schema";
import { accessWorkspace, effectivePersonAccess, saveAccessRole, savePersonAccess } from "@/features/permissions/permissions.server";
import { savePersonAccessSchema, saveRoleSchema } from "@/features/permissions/permissions-directory";
import { sessionCookieName, verifyChurchSession } from "@/lib/auth-session.server";
import { sameOrigin } from "@/lib/auth-directory";

export const accessApi = new Hono<{ Variables: { actor: string; platform: boolean; personId: string } }>();
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
accessApi.use("/*", async (c, next) => {
  if (c.req.method !== "GET" && !sameOrigin(c.req.raw)) return c.json({ error: "Request blocked." }, 403);
  const session = await verifyChurchSession(getCookie(c, sessionCookieName));
  if (session) {
    if (session.church.id !== c.req.param("churchId")) return c.json({ error: "Cross-church access denied." }, 403);
    if (!(await effectivePersonAccess(session.church.id, session.person.id, "users-roles", "read")).allowed) return c.json({ error: "Permission denied." }, 403);
    if (c.req.method !== "GET") return c.json({ error: "Permission changes require the developer console." }, 403);
    c.set("actor", session.person.id); c.set("platform", false); c.set("personId", session.person.id);
    return await next();
  }
  if (await hasDevSession(getCookie(c, devCookieName))) { c.set("actor", "platform-admin"); c.set("platform", true); return await next(); }
  const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  const clientId = process.env["WORKOS_CLIENT_ID"]?.trim().replace(/^['"]|['"]$/g, "");
  if (!token || !clientId) return c.json({ error: "Sign in to manage permissions." }, 401);
  try {
    jwks ??= createRemoteJWKSet(new URL(`https://api.workos.com/sso/jwks/${clientId}`));
    const { payload } = await jwtVerify(token, jwks, { issuer: "https://api.workos.com", algorithms: ["RS256"] });
    if (payload["client_id"] !== clientId || !payload.sub) return c.json({ error: "Invalid session." }, 401);
    const db = await getDb();
    const [person] = await db.select().from(people).where(and(eq(people.workosUserId, payload.sub), eq(people.churchId, c.req.param("churchId") ?? ""), eq(people.status, "active")));
    if (!person) return c.json({ error: "You do not belong to this church." }, 403);
    const access = await effectivePersonAccess(person.churchId, person.id, "users-roles", c.req.method === "GET" ? "read" : "delegate");
    if (!access.allowed) return c.json({ error: "Permission denied." }, 403);
    // Church users cannot grant privileges beyond their own scope; platform admins configure access.
    if (c.req.method !== "GET") return c.json({ error: "Permission changes currently require the developer console." }, 403);
    c.set("actor", payload.sub); c.set("platform", false); c.set("personId", person.id);
    return await next();
  } catch { return c.json({ error: "Invalid or expired session." }, 401); }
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
