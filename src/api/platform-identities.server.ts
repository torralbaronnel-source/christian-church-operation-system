import { Hono } from "hono";

import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The identity registry, read from the console.
//
// No session means no answer: one person may belong to several churches, so no
// single church's portal may see this list. A console seat that reaches one
// church sees that church's own roll, because the directory is filtered by the
// staff member's scope rather than because the endpoint gave them more.
export const platformIdentitiesApi = new Hono();

platformIdentitiesApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

platformIdentitiesApi.post("/list", async (c) => {
  await requireDevAccess();
  const input = ((await readBody(c)) ?? {}) as { query?: string; filter?: string };
  const { listIdentities } = await import("@/features/membership/identity-directory.server");
  return c.json(await listIdentities(input));
});

platformIdentitiesApi.post("/detail", async (c) => {
  await requireDevAccess();
  const { identityId } = ((await readBody(c)) ?? {}) as { identityId?: string };
  if (!identityId?.trim()) return c.json({ error: "Choose a person." }, 400);
  const { identityDetail } = await import("@/features/membership/identity-directory.server");
  const detail = await identityDetail(identityId.trim());
  if (!detail) return c.json({ error: "That identity is not on file." }, 404);
  return c.json(detail);
});

// Joining two identities that are one person, and undoing it. A write, so it
// needs write access, and the actor's own name is recorded rather than the JSON.
platformIdentitiesApi.post("/link", async (c) => {
  const staff = await requireDevAccess("write");
  const body = ((await readBody(c)) ?? {}) as {
    sourceId?: string;
    targetId?: string;
    reason?: string;
  };
  if (!body.sourceId?.trim() || !body.targetId?.trim())
    return c.json({ error: "Choose both people." }, 400);
  const { linkIdentities } = await import("@/features/membership/identity-directory.server");
  const result = await linkIdentities({
    sourceId: body.sourceId.trim(),
    targetId: body.targetId.trim(),
    reason: (body.reason ?? "").trim(),
    actor: `${staff.fullName} (${staff.id})`,
  });
  return c.json(result, result.ok ? 200 : 409);
});

platformIdentitiesApi.post("/unlink", async (c) => {
  const staff = await requireDevAccess("write");
  const { sourceId } = ((await readBody(c)) ?? {}) as { sourceId?: string };
  if (!sourceId?.trim()) return c.json({ error: "Choose a person." }, 400);
  const { undoIdentityLink } = await import("@/features/membership/identity-directory.server");
  const result = await undoIdentityLink(sourceId.trim(), `${staff.fullName} (${staff.id})`);
  return c.json(result, result.ok ? 200 : 409);
});

platformIdentitiesApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
