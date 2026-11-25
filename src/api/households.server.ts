import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  assignMemberToHousehold,
  createHousehold,
  deleteHousehold,
  householdForMember,
  listHouseholds,
  syncHouseholdsFromMembers,
  updateHousehold,
} from "@/features/households/households.server";
import type { HouseholdChange, HouseholdRecord } from "@/features/households/households-directory";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The Household / Family Unit endpoints, served by the `ccos-api` worker.
//
// Transport only. Tenancy and permissions stay in `households.server.ts` and in
// the shared portal guard, so a hidden button can never link two churches.


const draftSchema = z.object({
  familyName: z.string().trim().min(1, "Family name is required."),
  address: z.string().optional(),
  notes: z.string().optional(),
  headMemberId: z.string().optional(),
});

export const householdsApi = new Hono();

householdsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

householdsApi.post("/list", async (c) => {
  const data = churchInput.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json(await listHouseholds(access.churchId));
});

householdsApi.post("/for-member", async (c) => {
  const data = churchInput
    .extend({ memberId: z.string().min(1, "Choose a member.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  return c.json((await householdForMember(data.memberId, access.churchId)) ?? null);
});

householdsApi.post("/create", async (c) => {
  const data = churchInput.extend({ draft: draftSchema }).parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(await createHousehold(data.draft, access.churchId));
});

householdsApi.post("/update", async (c) => {
  const data = churchInput
    .extend({ id: z.string().min(1, "Choose a family."), changes: draftSchema.partial() })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(await updateHousehold(data.id, data.changes as HouseholdChange, access.churchId));
});

householdsApi.post("/delete", async (c) => {
  const data = churchInput
    .extend({ id: z.string().min(1, "Choose a family.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const result = await deleteHousehold(data.id, access.churchId);
  return c.json(
    result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error },
  );
});

householdsApi.post("/sync", async (c) => {
  const data = churchInput.parse((await readBody(c)) || {});
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(await syncHouseholdsFromMembers(access.churchId));
});

householdsApi.post("/assign-member", async (c) => {
  const data = churchInput
    .extend({
      memberId: z.string().min(1, "Choose a member."),
      householdId: z.string().nullable(),
      role: z.string().nullable().optional(),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  return c.json(
    await assignMemberToHousehold(
      data.memberId,
      data.householdId,
      data.role ?? null,
      access.churchId,
    ),
  );
});

householdsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

export type { HouseholdRecord };
