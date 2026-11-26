import { Hono } from "hono";

import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The login registry, from the console.
//
// One address is one login, platform-wide. This route answers the three
// questions the console asks about that: which address is this, what does it open,
// and does one address point at two different accounts that must be repaired.
//
// Every call needs a platform staff session; the repair needs write access, and
// the actor's own name goes into the audit record rather than anything the
// browser sent.
export const platformLoginsApi = new Hono();

platformLoginsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** What this address already opens — the pre-flight a creation form asks. */
platformLoginsApi.post("/check", async (c) => {
  await requireDevAccess();
  const { email } = ((await readBody(c)) ?? {}) as { email?: string };
  const { loginUses, findLoginIdentity } = await import("@/lib/login-identity.server");
  const { canonicalEmail, looksLikeEmail, claimLogin } = await import(
    "@/lib/login-identity-directory"
  );

  if (!looksLikeEmail(email ?? "")) return c.json({ error: "That email does not look right." }, 400);

  const uses = await loginUses(email ?? "");
  const known = await findLoginIdentity(email ?? "");
  const claim = claimLogin({
    email: email ?? "",
    existingWorkosUserId: known?.workosUserId ?? null,
    uses,
  });

  return c.json({
    email: canonicalEmail(email),
    verdict: claim.verdict,
    workosUserId: claim.verdict === "link" ? claim.workosUserId : null,
    churches: uses.map((use) => use.churchName),
    willInvite: claim.verdict === "new",
  });
});

/** Every address pointing at more than one WorkOS user: the repair queue. */
platformLoginsApi.post("/duplicates", async (c) => {
  await requireDevAccess();
  const { duplicateLoginReport } = await import("@/lib/login-identity.server");
  return c.json(await duplicateLoginReport());
});

/**
 * Point every church row for one address at a single login.
 *
 * The repair is additive: no person row, role or membership is deleted, so a
 * church keeps the access it granted. What changes is which account the address
 * resolves to, which is what makes one address one login again.
 */
platformLoginsApi.post("/repair", async (c) => {
  await requireDevAccess("write");
  const { email, keepWorkosUserId } = ((await readBody(c)) ?? {}) as {
    email?: string;
    keepWorkosUserId?: string;
  };
  if (!email?.trim() || !keepWorkosUserId?.trim()) {
    return c.json({ error: "Choose the address and the login to keep." }, 400);
  }
  const { repairLoginIdentity } = await import("@/lib/login-identity.server");
  const result = await repairLoginIdentity(email.trim(), keepWorkosUserId.trim());
  return c.json(result, result.ok ? 200 : 409);
});

platformLoginsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
