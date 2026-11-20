import { queryOptions } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { AuthState, ChurchBrand } from "./auth-directory";
export const AuthContext = createContext<AuthState>({ authenticated: false });
export const useAuth = () => useContext(AuthContext);
export async function authRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/auth/${path}`, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Could not sign in. Try again."); return data;
}
export const authQuery = queryOptions({ queryKey: ["auth-session"], queryFn: () => authRequest<AuthState>("me"), staleTime: 30_000, retry: false });
export const churchBrandQuery = (slug: string) => queryOptions({ queryKey: ["church-brand", slug], queryFn: () => authRequest<ChurchBrand>(`churches/${encodeURIComponent(slug)}`), retry: false });