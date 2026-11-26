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

/** The Global Registry: every person, every church holding them, and their card. */
platformIdentitiesApi.post("/people", async (c) => {
  await requireDevAccess();
  const input = ((await readBody(c)) ?? {}) as { query?: string; filter?: string };
  const { readGlobalRegistry } = await import("@/features/membership/global-registry.server");
  return c.json(await readGlobalRegistry(input));
});

/** The numbers more than one person holds, so the office can look at them. */
platformIdentitiesApi.post("/numbers", async (c) => {
  await requireDevAccess();
  const { reportSharedNumbers } = await import("@/features/membership/global-registry.server");
  return c.json(await reportSharedNumbers());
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

/** Create a card for a person from the registry, so the office need not hunt. */
platformIdentitiesApi.post("/pass/issue", async (c) => {
  const body = ((await readBody(c)) ?? {}) as { memberId?: string };
  if (!body.memberId?.trim()) return c.json({ error: "Choose the person." }, 400);
  await requireDevAccess("write");
  const { issueMemberQr } = await import("@/features/membership/member-identity.server");
  const issued = await issueMemberQr(body.memberId.trim());
  if (!issued) return c.json({ ok: false, error: "That member is not on file." }, 404);
  return c.json({ ok: true, ...issued });
});

/** Void a card from the registry, so a lost pass need not wait for the church. */
platformIdentitiesApi.post("/pass/revoke", async (c) => {
  await requireDevAccess("write");
  const body = ((await readBody(c)) ?? {}) as { tokenId?: string; reason?: string };
  if (!body.tokenId?.trim()) return c.json({ error: "Choose the card to void." }, 400);
  const { revokeMemberQr } = await import("@/features/membership/member-identity.server");
  const result = await revokeMemberQr(
    body.tokenId.trim(),
    (body.reason ?? "Voided from the global registry.").trim(),
  );
  return c.json(result, result.ok ? 200 : 409);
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
