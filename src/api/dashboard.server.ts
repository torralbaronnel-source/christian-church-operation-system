import { Hono } from "hono";
import { requestIdentity, requirePortalAccess } from "@/lib/auth-session.server";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import { membershipScopeInputSchema } from "@/schemas/membership.schema";
import { dashboardSnapshot } from "@/features/dashboard/dashboard.server";
import { readBody } from "./route-helpers";

/**
 * The first screen's one read.
 *
 * The church comes from the session, never from the request body, exactly like
 * every other church route. Reading the roll is the price of the page, and the
 * books are added only when this person may read them - so a church secretary
 * without the finance grant gets a usable dashboard instead of a refusal.
 */

const dashboardApi = new Hono();

/** Deny by default: a permission store that cannot be read grants nothing. */
async function holdsFinance(churchId: string): Promise<boolean> {
  const person = (await requestIdentity()).session?.person;
  if (!person) return false;
  try {
    return (await effectivePersonAccess(churchId, person.id, "finance", "read")).allowed;
  } catch {
    return false;
  }
}

dashboardApi.post("/snapshot", async (c) => {
  const data = membershipScopeInputSchema.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const includeFinance = await holdsFinance(access.churchId);
  return c.json(await dashboardSnapshot(access.churchId, { includeFinance }));
});

export { dashboardApi };
