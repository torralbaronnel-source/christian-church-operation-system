import { queryOptions } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { apiUrl } from "./api-base";
import type { AuthState, ChurchBrand, Membership } from "./auth-directory";
import { parsePortalAuthState } from "./auth-directory";

// The session token the server hands back on sign-in. It is kept in
// sessionStorage as well as in the HttpOnly cookie: an embedded preview on
// another site is a third-party context, where browsers drop our SameSite
// cookie, so every call also carries the token as an Authorization header.
const TOKEN_KEY = "ccos_portal_token";

export function setSessionToken(token: string) {
  if (typeof window !== "undefined") window.sessionStorage.setItem(TOKEN_KEY, token);
}

export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function clearSessionToken() {
  if (typeof window !== "undefined") window.sessionStorage.removeItem(TOKEN_KEY);
}

/** Headers for an API call: the session token rides along when we have one. */
export function sessionHeaders(init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = getSessionToken();
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

export const AuthContext = createContext<AuthState>({ authenticated: false });
export const useAuth = () => useContext(AuthContext);

export async function authRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/auth/${path}`), { credentials: "include", ...init, headers: sessionHeaders(init) });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }

  // A proxy or crash page can answer with HTML. Read the body as text first,
  // so a "<!DOCTYPE ..." reply never turns into an unreadable JSON SyntaxError.
  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const rawBody = await response.text().catch(() => "");

  if (!response.ok) {
    if (response.status === 429) throw new Error("Too many attempts. Try again in 15 minutes.");
    if (isJson) {
      const payload = safeParse<{ error?: string }>(rawBody);
      if (payload?.error) throw new Error(payload.error);
    }
    if (response.status >= 500) throw new Error("The authentication service is temporarily unavailable. Try again.");
    throw new Error(`Request failed with status ${response.status}.`);
  }

  if (!isJson) throw new Error("The server returned an unexpected response. Try again.");

  const data = safeParse<T>(rawBody);
  if (data === null) throw new Error("The server returned an unexpected response. Try again.");
  return data;
}

function safeParse<T>(body: string): T | null {
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}

export const authQuery = queryOptions({
  queryKey: ["auth-session"],
  queryFn: async (): Promise<AuthState> => {
    const state = parsePortalAuthState(await authRequest<unknown>("me"));
    // A token that no longer verifies would bounce the page on every reload.
    if (!state.authenticated && !state.developer) clearSessionToken();
    return state;
  },
  staleTime: 30_000,
  retry: false,
});

export const churchBrandQuery = (slug: string) => queryOptions({ queryKey: ["church-brand", slug], queryFn: () => authRequest<ChurchBrand>(`churches/${encodeURIComponent(slug)}`), retry: false });

/**
 * The churches this identity may enter, for the in-portal switcher.
 *
 * Read from the rolls by the session's own email, so the list is exactly what the
 * server would let this person open — the menu cannot offer a church that
 * `/switch-church` would then refuse.
 */
export const myChurchesQuery = queryOptions({
  queryKey: ["my-churches"],
  queryFn: () => authRequest<{ activeChurchId: string; memberships: Membership[] }>("my-churches"),
  staleTime: 60_000,
  retry: false,
});

/** The church whose own address this is, or null on the platform's own host. */
export const domainChurchQuery = queryOptions({
  queryKey: ["domain-church"],
  // The browser's own address is sent along: the API runs on another host, so
  // the worker cannot see which church address the visitor is on.
  queryFn: () =>
    authRequest<ChurchBrand | null>(
      `domain?host=${encodeURIComponent(typeof window === "undefined" ? "" : window.location.hostname)}`,
    ),
  retry: false,
});
