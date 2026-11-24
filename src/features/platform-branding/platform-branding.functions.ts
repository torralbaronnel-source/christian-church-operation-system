import { apiRequest } from "@/lib/api-client";
import type { BrandAudit, PlatformBranding } from "./platform-branding-directory";

// Client-callable platform-branding functions.
//
// Every call travels to the `ccos-api` worker, where `requireDevAccess` decides
// whether the caller is platform staff at all. Nothing here names a church from
// a church session — the console deliberately edits other tenants.

export type PlatformBrandingPayload = {
  branding: PlatformBranding;
  summary: {
    total: number;
    passing: number;
    failing: number;
    locked: number;
    averageScore: number;
  };
};

export const readPlatformBrandingFn = (): Promise<PlatformBrandingPayload> =>
  apiRequest<PlatformBrandingPayload>("/api/platform/branding/read", { method: "POST", body: {} });

export const savePlatformBrandingFn = (input: {
  data: PlatformBranding;
}): Promise<PlatformBrandingPayload> =>
  apiRequest<PlatformBrandingPayload>("/api/platform/branding/save", {
    method: "PUT",
    body: { branding: input.data },
  });

export const auditAllChurchesFn = (): Promise<{
  ok: true;
  timestamp: string;
  summary: PlatformBrandingPayload["summary"];
  results: BrandAudit[];
}> =>
  apiRequest("/api/platform/branding/audit-all", {
    method: "GET",
  });

export const applyPresetFn = (input: {
  data: { churchIds: string[]; presetId: string };
}): Promise<{ ok: true; applied: number; preset: string }> =>
  apiRequest("/api/platform/branding/apply-preset", { method: "POST", body: input.data });

export const purgeBrandAssetsFn = (input: {
  data: { churchIds: string[] };
}): Promise<{ ok: true; purged: number }> =>
  apiRequest("/api/platform/branding/purge-cache", { method: "POST", body: input.data });

export const setBrandingLockFn = (input: {
  data: { churchId: string; locked: boolean };
}): Promise<{ ok: true; locked: boolean }> =>
  apiRequest("/api/platform/branding/lock-tenant", { method: "PUT", body: input.data });

export const uploadPlatformAssetFn = (input: {
  data: { slot: string; fileName: string; contentType: string; dataBase64: string };
}): Promise<{ url: string; key: string }> =>
  apiRequest("/api/platform/branding/upload", { method: "POST", body: input.data });
