import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { normalizeMilestoneKind } from "@/features/certificates/certificates-directory";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The spiritual milestones and certificate endpoints, served by `ccos-api`.
//
// Transport only: the tenant scoping, the journey rules and the permission
// checks still live in `certificates.server.ts` and the shared portal guard, so
// a hidden button still cannot reach another church's records.



const draftSchema = z.object({
  kind: z.string().min(1, "Choose the milestone."),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date this happened."),
  officiant: z.string().optional(),
  location: z.string().optional(),
  witness: z.string().optional(),
  notes: z.string().optional(),
});

export const certificatesApi = new Hono();

certificatesApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

certificatesApi.post("/list", async (c) => {
  const data = churchInput.parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const { listMilestones } = await import("@/features/certificates/certificates.server");
  return c.json(await listMilestones(access.churchId));
});

certificatesApi.post("/for-member", async (c) => {
  const data = churchInput
    .extend({ memberId: z.string().min(1, "Choose a member.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const { milestonesForMember } = await import("@/features/certificates/certificates.server");
  return c.json(await milestonesForMember(data.memberId, access.churchId));
});

certificatesApi.post("/create", async (c) => {
  const data = churchInput
    .extend({ memberId: z.string().min(1, "Choose a member."), draft: draftSchema })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const { createMilestone } = await import("@/features/certificates/certificates.server");
  return c.json(
    await createMilestone(
      data.memberId,
      { ...data.draft, kind: normalizeMilestoneKind(data.draft.kind) },
      access.churchId,
    ),
  );
});

certificatesApi.post("/issue", async (c) => {
  const data = churchInput
    .extend({ id: z.string().min(1, "Choose a milestone to certify.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const { issueCertificate } = await import("@/features/certificates/certificates.server");
  return c.json(await issueCertificate(data.id, access.churchId));
});

certificatesApi.post("/delete", async (c) => {
  const data = churchInput
    .extend({ id: z.string().min(1, "Choose a milestone.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const { deleteMilestone } = await import("@/features/certificates/certificates.server");
  const result = await deleteMilestone(data.id, access.churchId);
  return c.json(
    result.ok
      ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
      : { ok: false, error: result.error },
  );
});

certificatesApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
