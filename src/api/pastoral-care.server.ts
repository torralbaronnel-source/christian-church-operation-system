import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchRefSchema as churchRef } from "@/schemas/common.schema";

// The Pastoral Care endpoints, served by `ccos-api`.
//
// Transport only: the console, `pastoral.notes` and the `create` action are all
// asked for here exactly as the app's own wrapper asked for them, so this route
// cannot widen who reads a care note. The reason a note list is refused travels
// back with the message — it is never swallowed.



export const pastoralApi = new Hono();

pastoralApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

pastoralApi.post("/list", async (c) => {
  const data = z.object({ churchId: churchRef }).parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "pastoral-care", "view-confidential");
  const { listPastoralNotes } = await import("@/features/pastoral-care/pastoral.server");
  return c.json(await listPastoralNotes(access.churchId));
});

pastoralApi.post("/save", async (c) => {
  const data = z
    .object({
      memberId: z.string().min(1, "Choose a member."),
      notes: z.string().trim().min(3, "Write at least a short note.").max(2000),
      author: z.string().trim().optional(),
      churchId: churchRef,
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "pastoral-care", "create");
  const { savePastoralNote } = await import("@/features/pastoral-care/pastoral.server");
  return c.json(
    await savePastoralNote({
      memberId: data.memberId,
      notes: data.notes,
      ...(data.author ? { author: data.author } : {}),
      churchId: access.churchId,
    }),
  );
});

pastoralApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
