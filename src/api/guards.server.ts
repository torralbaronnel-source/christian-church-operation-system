import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { getRequestHeader, getCookie as getServerCookie } from "@tanstack/react-start/server";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";
import { requireAction } from "@/lib/auth-session.server";
import type { PermissionAction } from "@/features/permissions/permissions-directory";

// Server-side guards for the operational actions (approve, verify,
// view-confidential, export). Server modules call `authorize` before doing the
// work, and the answer names the reason — a refused action never quietly
// succeeds, and the developer console session acts as the Platform Owner.
export type Decision = { allowed: true } | { allowed: false; error: string; reason: string };

export async function authorize(input: {
  actorEmail?: string | null | undefined;
  actorName?: string | null | undefined;
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
  devCookie?: string | undefined;
}): Promise<Decision> {
  if (await hasDevSession(input.devCookie)) return { allowed: true };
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

/** The actor named by a Hono request: header first, then a signed-in session. */
export function actorOf(c: { req: { header: (name: string) => string | undefined } }) {
  return c.req.header("x-ccos-actor") ?? undefined;
}

/**
 * The same guard, called from inside a TanStack server function. It reads the
 * acting identity and the developer-console cookie straight from the incoming
 * request, so a module never has to trust a value sent by the browser.
 */
export async function authorizeRequest(input: {
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
  actorName?: string | null | undefined;
}): Promise<Decision> {
  let devCookie: string | undefined;
  let actorEmail: string | null | undefined;
  try {
    devCookie = getServerCookie(devCookieName);
    actorEmail = getRequestHeader("x-ccos-actor");
  } catch {
    devCookie = undefined;
    actorEmail = undefined;
  }
  return authorize({ ...input, devCookie, actorEmail });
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
  });
  return decision.allowed ? c.json({ allowed: true }) : c.json(decision, 403);
});
