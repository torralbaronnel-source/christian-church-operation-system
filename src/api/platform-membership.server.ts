import { Hono } from "hono";
import { z } from "zod";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { requireDevAccess } from "@/lib/dev-access.server";

// Platform transport for the central membership registry.
//
// Each endpoint asks for a platform staff session before it touches anything,
// and a refusal comes back as one sentence in the shape the console already
// shows. The rules themselves live in
// `src/features/membership/member-affiliation-directory.ts`; nothing is decided
// here.

export const platformMembershipApi = new Hono();

const affiliationRole = z.enum(["primary", "participating"]);

/** POST /api/platform/membership/affiliations — the ties a member holds. */
platformMembershipApi.post("/affiliations", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      memberId: z.string().trim().min(1, "Choose a member."),
    })
    .parse(await readBody(c));
  const { listMemberAffiliations } = await import(
    "@/features/membership/member-affiliation.server"
  );
  return c.json(await listMemberAffiliations(data.memberId));
});

/** POST /api/platform/membership/targets — churches the member may be tied to. */
platformMembershipApi.post("/targets", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      memberId: z.string().trim().min(1, "Choose a member."),
    })
    .parse(await readBody(c));
  const { affiliationTargetsForMember } = await import(
    "@/features/membership/member-affiliation.server"
  );
  return c.json(await affiliationTargetsForMember(data.memberId));
});

/** POST /api/platform/membership/affiliate — tie a member to a second church. */
platformMembershipApi.post("/affiliate", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      memberId: z.string().trim().min(1, "Choose a member."),
      churchId: z.string().trim().min(1, "Choose a church."),
      role: affiliationRole.default("participating"),
      startedOn: z.string().trim().optional(),
      notes: z.string().trim().max(300, "Keep the note under 300 characters.").optional(),
    })
    .parse(await readBody(c));
  const { createMemberAffiliation } = await import(
    "@/features/membership/member-affiliation.server"
  );
  return c.json(
    await createMemberAffiliation({
      memberId: data.memberId,
      churchId: data.churchId,
      role: data.role,
      startedOn: data.startedOn ?? null,
      notes: data.notes ?? null,
      actor: staff.email,
    }),
  );
});

/** POST /api/platform/membership/end-affiliation — end a tie, keeping its history. */
platformMembershipApi.post("/end-affiliation", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      affiliationId: z.string().trim().min(1, "Choose the affiliation to end."),
    })
    .parse(await readBody(c));
  const { endMemberAffiliation } = await import(
    "@/features/membership/member-affiliation.server"
  );
  return c.json(await endMemberAffiliation({ ...data, actor: staff.email }));
});

/** POST /api/platform/membership/directory — every person, with their own church. */
platformMembershipApi.post("/directory", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      limit: z.number().int().min(1).max(200).default(100),
    })
    .parse(await readBody(c).catch(() => ({})));
  const { listRegistryPeople } = await import("@/features/membership/member-affiliation.server");
  return c.json(await listRegistryPeople(data.limit));
});

/** POST /api/platform/membership/counts — how many people each church counts. */
platformMembershipApi.post("/counts", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      churchIds: z.array(z.string().trim().min(1)).max(200, "Ask for at most 200 churches."),
    })
    .parse(await readBody(c));
  const { affiliationCountsByChurch } = await import(
    "@/features/membership/member-affiliation.server"
  );
  const counts = await affiliationCountsByChurch(data.churchIds);
  return c.json(Object.fromEntries(counts));
});

platformMembershipApi.onError((err, c) => {
  const message = messageFor(err);
  return c.json({ error: message }, refusalStatus(message));
});
