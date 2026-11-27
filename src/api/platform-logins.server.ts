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
  const { addressHolders, loginUses, findLoginIdentity } =
    await import("@/lib/login-identity.server");
  const { canonicalEmail, looksLikeEmail, claimLogin, addressPreview } =
    await import("@/lib/login-identity-directory");

  if (!looksLikeEmail(email ?? ""))
    return c.json({ error: "That email does not look right." }, 400);

  const holders = await addressHolders();
  const uses = await loginUses(email ?? "");
  const known = await findLoginIdentity(email ?? "");
  const claim = claimLogin({
    email: email ?? "",
    existingWorkosUserId: known?.workosUserId ?? null,
    uses,
  });

  // The sentence the form shows agrees with the guardrail that will actually run:
  // same holders, same rule, one wording. Platform staff are included, so an
  // operator who also runs a church is not told "new address".
  const preview = addressPreview(email ?? "", holders);
  const duplicates = (await import("@/lib/login-identity-directory"))
    .duplicateAddresses(holders)
    .filter((row) => row.email === canonicalEmail(email)).length;

  return c.json({
    email: canonicalEmail(email),
    verdict: claim.verdict,
    workosUserId: claim.verdict === "link" ? claim.workosUserId : null,
    churches: uses.map((use) => use.churchName),
    willInvite: claim.verdict === "new",
    // What happens next, in one sentence the form prints as-is.
    preview,
    duplicates,
    platformUser: holders.some(
      (row) => row.source === "platform" && canonicalEmail(row.email) === canonicalEmail(email),
    ),
  });
});

/** Every address pointing at more than one WorkOS user: the repair queue. */
platformLoginsApi.post("/duplicates", async (c) => {
  await requireDevAccess();
  const { addressHolders, duplicateLoginReport } = await import("@/lib/login-identity.server");
  const { groupAddresses } = await import("@/lib/login-identity-directory");
  const duplicates = await duplicateLoginReport();
  // The full picture of every address on the platform, so the Logins screen can
  // show one login per address rather than only the broken ones.
  const all = Array.from(groupAddresses(await addressHolders()).values()).map((entry) => ({
    email: entry.email,
    workosUserIds: entry.workosUserIds,
    churches: entry.churches,
    platform: entry.platform,
    rows: entry.rows.length,
    duplicate: entry.workosUserIds.length > 1,
  }));
  return c.json({ duplicates, all });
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
