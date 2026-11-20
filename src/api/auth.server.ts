import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { devCookieName, hasDevSession } from "@/lib/dev-access.server";
import { platformProfile, platformRoleLabels, platformRoles, resolveIdentity } from "@/lib/auth-session.server";

// The sign-in endpoints. Identity itself stays in WorkOS: this module only
// turns a verified WorkOS session into a CCOS profile. A platform operator gets
// an invisible synthetic profile and is never written to a church's people roll.
export const authApi = new Hono<{ Variables: { actorEmail: string; platformRole: string } }>();
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

type Claim = { workosUserId: string; email: string | null };

/** Verify a WorkOS bearer token, returning the claims CCOS acts on. */
async function claimsOf(c: { req: { header: (name: string) => string | undefined } }): Promise<Claim | null> {
  const clientId = process.env["WORKOS_CLIENT_ID"]?.trim().replace(/^['"]|['"]$/g, "");
  const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token || !clientId) return null;
  try {
    jwks ??= createRemoteJWKSet(new URL(`https://api.workos.com/sso/jwks/${clientId}`));
    const { payload } = await jwtVerify(token, jwks, { issuer: "https://api.workos.com", algorithms: ["RS256"] });
    if (payload["client_id"] !== clientId || !payload.sub) return null;
    const email = typeof payload["email"] === "string" ? payload["email"] : null;
    return { workosUserId: payload.sub, email };
  } catch {
    return null;
  }
}

// Public: the platform tier labels, so a page can name them before signing in.
/** GET /api/auth/platform-roles — the platform tier labels the portal shows. */
authApi.get("/platform-roles", (c) => c.json({ roles: platformRoles.map((role) => ({ role, label: platformRoleLabels[role] })) }));

authApi.use("/*", async (c, next) => {
  if (await hasDevSession(getCookie(c, devCookieName))) {
    c.set("actorEmail", "platform-developer");
    c.set("platformRole", "admin");
    return await next();
  }
  const claim = await claimsOf(c);
  if (!claim) return c.json({ error: "Sign in to continue." }, 401);
  c.set("actorEmail", claim.email ?? claim.workosUserId);
  return await next();
});

/**
 * GET /api/auth/me — who is signed in.
 * Platform operators come back as a synthetic profile with `tenant: false`;
 * nothing is written to any church's people table to answer this.
 */
authApi.get("/me", async (c) => {
  const churchId = c.req.query("churchId") ?? c.req.header("x-ccos-church") ?? undefined;
  const claim = await claimsOf(c);
  if (!claim) {
    // Developer console sessions act as the seeded platform owner.
    return c.json({
      tier: "platform",
      platformRole: "owner",
      roleSlug: "platform-owner",
      profile: { ...platformProfile({ id: "plt_01", email: "torralba.ronnel@gmail.com", fullName: "Ronnel Torralba", platformRole: "owner" }), synthetic: true },
    });
  }
  const identity = await resolveIdentity({ workosUserId: claim.workosUserId, email: claim.email, churchId: churchId ?? null });
  if (!identity) return c.json({ error: "No CCOS profile matches this sign-in." }, 403);
  if (identity.tier === "platform") {
    return c.json({ tier: "platform", platformRole: identity.profile.platformRole, roleSlug: identity.profile.roleSlug, profile: identity.profile });
  }
  return c.json({
    tier: "tenant",
    platformRole: null,
    roleSlug: identity.roleSlug,
    profile: { id: identity.personId, churchId: identity.churchId, fullName: identity.fullName, email: claim.email, tenant: true, synthetic: false },
  });
});

authApi.onError((error, c) => c.json({ error: error.message || "Could not complete sign-in." }, 400));
