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

platformIdentitiesApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
