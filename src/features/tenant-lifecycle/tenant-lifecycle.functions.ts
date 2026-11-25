import { apiRequest } from "@/lib/api-client";
import type { TenantManifest, TenantPurgeResult, TenantStatusResult } from "./tenant-lifecycle.server";

// Client-callable tenant lifecycle functions.
//
// Every call travels to the `ccos-api` worker, where `requireDevAccess` decides
// whether the caller is platform staff at all. The console deliberately acts on
// other tenants, so no church session is involved.

export type TenantManifestPayload = TenantManifest;

export const readTenantManifestFn = (input: { data: { churchId: string } }): Promise<TenantManifestPayload> =>
  apiRequest<TenantManifestPayload>(`/api/platform/tenants/${encodeURIComponent(input.data.churchId)}/manifest`, {
    method: "POST",
    body: {},
  });

export const changeTenantStatusFn = (input: {
  data: { churchId: string; action: "suspend" | "archive" | "reactivate" };
}): Promise<TenantStatusResult> =>
  apiRequest<TenantStatusResult>(
    `/api/platform/tenants/${encodeURIComponent(input.data.churchId)}/${input.data.action}`,
    { method: "POST", body: {} },
  );

export const purgeTenantFn = (input: {
  data: { churchId: string; confirmSlug: string; reason: string };
}): Promise<TenantPurgeResult> =>
  apiRequest<TenantPurgeResult>(`/api/platform/tenants/${encodeURIComponent(input.data.churchId)}/purge`, {
    method: "POST",
    body: { confirmSlug: input.data.confirmSlug, reason: input.data.reason },
  });
