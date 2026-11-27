// Server-only WorkOS (AuthKit) client for the platform `/dev` portal.
//
// Identity, users and credentials live in WorkOS — never in Turso. This module
// only creates the WorkOS organization for a church and sends the first admin's
// invitation email; the church row in Turso keeps the invitation/user id so the
// portal can show who was provisioned.
//
// Plain fetch instead of an SDK: one dependency less, and the REST call is small.

const WORKOS_API = "https://api.workos.com";

function env(name: string): string {
  const raw = process.env[name];
  return (raw ?? "").trim().replace(/"/g, "").replace(/'/g, "");
}

/**
 * The copy of the key in `.env.txt` came with an extra leading letter, so the
 * pasted value starts with `ssk_` instead of WorkOS' documented `sk_`. Removing
 * that spare letter gives the real key; a correctly pasted key is left alone.
 */
function apiKey(): string | null {
  const raw = env("WORKOS_API_KEY");
  if (!raw) return null;
  const key = raw.startsWith("s") && raw.slice(1).startsWith("sk_") ? raw.slice(1) : raw;
  return key || null;
}

export function workosConfigured(): boolean {
  return apiKey() !== null;
}

export type WorkosResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(
  path: string,
  init: { method: "GET" | "POST" | "PUT"; body?: unknown },
): Promise<WorkosResult<T>> {
  const key = apiKey();
  if (!key) return { ok: false, error: "WorkOS is not configured (WORKOS_API_KEY is missing)." };

  try {
    const request: RequestInit = {
      method: init.method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    };
    if (init.body !== undefined) request.body = JSON.stringify(init.body);

    const response = await fetch(`${WORKOS_API}${path}`, {
      ...request,
      signal: AbortSignal.timeout(15_000),
      redirect: "manual",
    });

    const text = await response.text();
    const parsed: unknown = text ? JSON.parse(text) : {};

    if (!response.ok) {
      const message =
        (parsed as { message?: string }).message ??
        (parsed as { errors?: { message?: string }[] }).errors?.[0]?.message ??
        `WorkOS returned ${response.status}.`;
      return { ok: false, error: message };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return { ok: false, error: "Could not reach WorkOS. Check the network and try again." };
  }
}

/** One WorkOS organization per church, so its admins are grouped there. */
export async function createWorkosOrganization(
  name: string,
  externalId: string,
  domain?: string | undefined,
): Promise<WorkosResult<{ id: string }>> {
  const body: Record<string, string> = { name, external_id: externalId };
  const bare = (domain ?? "").trim();
  if (bare) body["domains"] = bare;
  return call<{ id: string }>("/organizations", { method: "POST", body });
}

/**
 * Emails the admin a WorkOS invitation; accepting it creates their WorkOS user.
 *
 * No product flow calls this any more. Credentials go out through Resend instead,
 * with a password this platform generated, so a church keeps its own branding and
 * nobody waits on an invitation to open a portal that already exists. It is kept
 * exported because the admin tests assert it is never called — a tripwire, not a
 * function to reach for.
 */
export async function inviteAdmin(
  email: string,
  organizationId: string | null,
): Promise<WorkosResult<{ id: string; user_id?: string; token?: string }>> {
  const body: Record<string, string> = { email };
  if (organizationId) body["organization_id"] = organizationId;
  return call<{ id: string; user_id?: string; token?: string }>("/user_management/invitations", {
    method: "POST",
    body,
  });
}

/** Accept link the portal can show when the invitation email is not enough. */
export function invitationUrl(token: string | undefined): string | null {
  return token ? `https://api.workos.com/invitations/${token}/accept` : null;
}

/** Drops a pending invitation (used when a test invite has to be cleaned up). */
export async function revokeInvitation(
  invitationId: string,
): Promise<WorkosResult<{ id: string }>> {
  return call<{ id: string }>(`/user_management/invitations/${invitationId}/revoke`, {
    method: "POST",
  });
}

/** Password verification is server-to-server; provider tokens never reach the browser. */
export async function authenticatePassword(email: string, password: string) {
  const clientId = env("WORKOS_CLIENT_ID");
  if (!clientId) return { ok: false as const, error: "Sign-in is not configured." };
  return call<{ user: { id: string; email: string; email_verified: boolean } }>(
    "/user_management/authenticate",
    {
      method: "POST",
      body: {
        client_id: clientId,
        client_secret: apiKey(),
        grant_type: "password",
        email,
        password,
      },
    },
  );
}

/**
 * Headless account creation, with the password set immediately.
 *
 * `email_verified: true` is deliberate: WorkOS then sends no verification or
 * invitation email, so the church admin hands the credential slip over by SMS
 * or Messenger instead of the member receiving a foreign `api.workos.com` link
 * that breaks the church's white-label.
 */
export async function createHeadlessWorkosUser(params: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<WorkosResult<{ id: string; email: string }>> {
  return call<{ id: string; email: string }>("/user_management/users", {
    method: "POST",
    body: {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      first_name: params.firstName.trim(),
      last_name: params.lastName.trim(),
      email_verified: true,
    },
  });
}

/**
 * Sets a new password on an existing identity.
 *
 * Setting a password also marks the address verified. `email_verified: true`
 * stops WorkOS mailing a confirmation link the person never expects, and it is
 * what makes the account usable: an identity that was only ever invited holds a
 * false flag, and a correct password on such an account must not be refused.
 */
export async function updateHeadlessWorkosPassword(
  workosUserId: string,
  newPassword: string,
): Promise<WorkosResult<{ id: string }>> {
  return call<{ id: string }>(`/user_management/users/${encodeURIComponent(workosUserId)}`, {
    method: "PUT",
    body: { password: newPassword, email_verified: true },
  }) as Promise<WorkosResult<{ id: string }>>;
}

/**
 * Updates the profile fields of an existing identity.
 *
 * Only the keys given are sent, so a name correction never touches the
 * password and a password reset never blanks the name. `email_verified: true`
 * stops WorkOS mailing the new address a confirmation link the person never
 * expects: platform staff have already verified who this is.
 */
export async function updateWorkosUserProfile(
  workosUserId: string,
  profile: { email?: string; firstName?: string; lastName?: string },
): Promise<WorkosResult<{ id: string }>> {
  const body: Record<string, unknown> = { email_verified: true };
  if (profile.email !== undefined) body["email"] = profile.email.trim().toLowerCase();
  if (profile.firstName !== undefined) body["first_name"] = profile.firstName.trim();
  if (profile.lastName !== undefined) body["last_name"] = profile.lastName.trim();
  return call<{ id: string }>(`/user_management/users/${encodeURIComponent(workosUserId)}`, {
    method: "PUT",
    body,
  }) as Promise<WorkosResult<{ id: string }>>;
}

/** Locate an existing verified identity; never create a second WorkOS account. */
export async function findWorkosStaff(email: string) {
  return call<{
    data: {
      id: string;
      email: string;
      email_verified: boolean;
      first_name?: string;
      last_name?: string;
    }[];
  }>(`/user_management/users?email=${encodeURIComponent(email)}`, { method: "GET" });
}
