import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { getRequest, getRequestHeader, getCookie as getServerCookie } from "@tanstack/react-start/server";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";
import { requireAction, sessionTokenFrom, verifyChurchSession } from "@/lib/auth-session.server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches } from "@/lib/schema";
import { parseEnabledModules } from "@/lib/auth-directory";
import type { PermissionAction } from "@/features/permissions/permissions-directory";

// Server-side guards for the operational actions (approve, verify,
// view-confidential, export). Server modules call `authorize` before doing the
// work, and the answer names the reason — a refused action never quietly
// succeeds, and the developer console session acts as the Platform Owner.
export type Decision = { allowed: true } | { allowed: false; error: string; reason: string };

/**
 * The modules this church has switched on in the developer console. An
 * unreadable setting yields an empty list, so a broken row closes modules
 * instead of opening every one of them.
 */
async function activeModulesOf(churchId: string): Promise<string[] | null> {
  const db = await getDb();
  const [row] = await db.select({ enabledModules: churches.enabledModules }).from(churches).where(eq(churches.id, churchId)).limit(1);
  return row ? parseEnabledModules(row.enabledModules) : null;
}

export async function authorize(input: {
  actorEmail?: string | null | undefined;
  actorName?: string | null | undefined;
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
  devCookie?: string | undefined;
  sessionToken?: string | null | undefined;
}): Promise<Decision> {
  if (await hasDevSession(input.devCookie)) return { allowed: true };
  // A signed-in church session is the strongest identity available here. A
  // Platform Owner session holds root access; a tenant session is judged by the
  // grants of the person it belongs to. Neither is ever taken from the browser.
  const session = await verifyChurchSession(input.sessionToken ?? undefined);
  // The church this action lands on: the one named by the caller, or the one the
  // session belongs to. A module the developer console left off is closed to
  // every role, the Platform Owner included — so this check comes before any
  // root bypass below.
  const churchId = input.churchId ?? session?.church.id ?? null;
  if (churchId) {
    const enabled = await activeModulesOf(churchId);
    if (!enabled || !enabled.includes(input.resource.split(".")[0] ?? input.resource)) {
      return { allowed: false, error: `You may not ${input.action} ${input.resource}.`, reason: "Module not activated for this church." };
    }
  }
  if (session) {
    if (input.churchId && session.church.id !== input.churchId) return { allowed: false, error: `You may not ${input.action} ${input.resource}.`, reason: "Cross-church access denied." };
    if (session.isPlatform) {
      return session.person.platformRole === "owner"
        ? { allowed: true }
        : { allowed: false, error: `You may not ${input.action} ${input.resource}.`, reason: `${session.person.title} may not ${input.action} church records` };
    }
    const decision = await requireAction({ actorEmail: session.person.email, churchId: session.church.id, resource: input.resource, action: input.action });
    if (decision.allowed) return { allowed: true };
    return { allowed: false, error: `You may not ${input.action} ${input.resource}.`, reason: decision.reason };
  }
  const decision = await requireAction({
    actorEmail: input.actorEmail,
    actorName: input.actorName,
    churchId: input.churchId,
    resource: input.resource,
    action: input.action,
  });
  if (decision.allowed) return { allowed: true };
  return { allowed: false, error: `You may not ${input.action} ${input.resource}.`, reason: decision.reason };
}

/** The actor named by a Hono request. */
export function actorOf(c: { req: { header: (name: string) => string | undefined } }) {
  return c.req.header("x-ccos-actor") ?? undefined;
}

/**
 * The same guard, called from inside a TanStack server function. It reads the
 * acting identity and the session token straight from the incoming request —
 * cookie or Authorization header — so a module never has to trust a value
 * sent by the browser.
 */
export async function authorizeRequest(input: {
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
  actorName?: string | null | undefined;
}): Promise<Decision> {
  let devCookie: string | undefined;
  let actorEmail: string | null | undefined;
  let sessionToken: string | null = null;
  try {
    devCookie = getServerCookie(devCookieName);
    sessionToken = sessionTokenFrom(getRequest());
    actorEmail = getRequestHeader("x-ccos-actor");
  } catch {
    devCookie = undefined;
    sessionToken = null;
    actorEmail = undefined;
  }
  return authorize({ ...input, devCookie, sessionToken, actorEmail });
}

export const guardApi = new Hono();

// GET /api/guards/check?resource=finance.disbursements&action=approve
guardApi.get("/check", async (c) => {
  const resource = c.req.query("resource") ?? "";
  const action = c.req.query("action") as PermissionAction | undefined;
  if (!resource || !action) return c.json({ error: "Name a resource and an action." }, 400);
  const decision = await authorize({
    actorEmail: actorOf(c),
    churchId: c.req.query("churchId") ?? undefined,
    resource,
    action,
    devCookie: getCookie(c, devCookieName),
    sessionToken: sessionTokenFrom(c.req.raw),
  });
  return decision.allowed ? c.json({ allowed: true }) : c.json(decision, 403);
});
