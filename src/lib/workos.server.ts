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
  init: { method: "GET" | "POST"; body?: unknown },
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

    const response = await fetch(`${WORKOS_API}${path}`, { ...request, signal: AbortSignal.timeout(15_000), redirect: "manual" });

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

/** Emails the admin an invitation; accepting it creates their WorkOS user. */
export async function inviteAdmin(
  email: string,
  organizationId: string | null,
): Promise<WorkosResult<{ id: string; user_id?: string; token?: string }>> {
  const body: Record<string, string> = { email };
  if (organizationId) body["organization_id"] = organizationId;
  return call<{ id: string; user_id?: string; token?: string }>(
    "/user_management/invitations",
    { method: "POST", body },
  );
}

/** Accept link the portal can show when the invitation email is not enough. */
export function invitationUrl(token: string | undefined): string | null {
  return token ? `https://api.workos.com/invitations/${token}/accept` : null;
}

/** Drops a pending invitation (used when a test invite has to be cleaned up). */
export async function revokeInvitation(invitationId: string): Promise<WorkosResult<{ id: string }>> {
  return call<{ id: string }>(`/user_management/invitations/${invitationId}/revoke`, {
    method: "POST",
  });
}

/** Password verification is server-to-server; provider tokens never reach the browser. */
export async function authenticatePassword(email: string, password: string) {
  const clientId = env("WORKOS_CLIENT_ID");
  if (!clientId) return { ok: false as const, error: "Sign-in is not configured." };
  return call<{ user: { id: string; email: string; email_verified: boolean } }>("/user_management/authenticate", {
    method: "POST", body: { client_id: clientId, client_secret: apiKey(), grant_type: "password", email, password },
  });
}

/** Locate an existing verified identity; never create a second WorkOS account. */
export async function findWorkosStaff(email: string) {
  return call<{ data: { id: string; email: string; email_verified: boolean; first_name?: string; last_name?: string }[] }>(`/user_management/users?email=${encodeURIComponent(email)}`, { method: 'GET' });
}
