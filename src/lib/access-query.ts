import { queryOptions } from "@tanstack/react-query";
import type { AccessWorkspace } from "@/features/permissions/permissions-directory";
import { apiUrl } from "./api-base";
import { sessionHeaders } from "./auth-query";

// The session rides both ways (cookie and header), so a preview that drops the
// cookie still reaches this church's permission records.
export async function accessRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/churches/${path}`), { credentials: "include", ...init, headers: sessionHeaders(init) });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const raw = await response.text().catch(() => "");
  let result: { error?: string } | null = null;
  try {
    result = raw ? (JSON.parse(raw) as { error?: string }) : null;
  } catch {
    result = null;
  }
  if (!response.ok) throw new Error(result?.error ?? `Request failed with status ${response.status}.`);
  if (result === null) throw new Error("The server returned an unexpected response. Try again.");
  return result as T;
}
export const accessQuery = (churchId: string) => queryOptions({ queryKey: ["access", churchId], queryFn: () => accessRequest<AccessWorkspace>(`${encodeURIComponent(churchId)}/access`), staleTime: 30_000, retry: false });
