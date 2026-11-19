import { queryOptions } from "@tanstack/react-query";
import type { AccessWorkspace } from "@/features/permissions/permissions-directory";
export async function accessRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/churches/${path}`, { ...init, credentials: "same-origin", headers: { "Content-Type": "application/json", ...init?.headers } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load permissions.");
  return result as T;
}
export const accessQuery = (churchId: string) => queryOptions({ queryKey: ["access", churchId], queryFn: () => accessRequest<AccessWorkspace>(`${encodeURIComponent(churchId)}/access`), staleTime: 30_000, retry: false });
