import { queryOptions } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { AuthState, ChurchBrand } from "./auth-directory";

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
  const response = await fetch(`/api/auth/${path}`, { credentials: "same-origin", ...init, headers: sessionHeaders(init) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Could not sign in. Try again.");
  return data;
}

export const authQuery = queryOptions({
  queryKey: ["auth-session"],
  queryFn: async (): Promise<AuthState> => {
    const state = await authRequest<AuthState>("me");
    // A token that no longer verifies would bounce the page on every reload.
    if (!state.authenticated && !state.developer) clearSessionToken();
    return state;
  },
  staleTime: 30_000,
  retry: false,
});

export const churchBrandQuery = (slug: string) => queryOptions({ queryKey: ["church-brand", slug], queryFn: () => authRequest<ChurchBrand>(`churches/${encodeURIComponent(slug)}`), retry: false });
