import { brandingDraftSchema, type ChurchBranding, type BrandingDraft } from "./branding-directory";
import type { BrandingResult } from "./branding.server";
import { apiRequest } from "@/lib/api-client";

// Client-callable branding functions.
//
// They travel to the `ccos-api` worker now, so the app itself holds no branding
// endpoint. The exported names, argument shapes and return types are unchanged,
// so every screen calling them needed no edit. Tenancy and permissions are still
// decided inside `branding.server.ts` from the session cookie — the browser
// never names a church it is not signed in to.

export const getBrandingFn = (input: { data: { churchId?: string } }): Promise<ChurchBranding> =>
  apiRequest<ChurchBranding>("/api/branding/read", { method: "POST", body: input.data ?? {} });

export const saveBrandingFn = (input: {
  data: { churchId?: string; draft: BrandingDraft };
}): Promise<BrandingResult<ChurchBranding>> => {
  // The draft is checked here too, so a bad colour is refused before it leaves
  // the browser and the same message the screen shows comes from one rule set.
  const draft = brandingDraftSchema.parse(input.data.draft);
  return apiRequest<BrandingResult<ChurchBranding>>("/api/branding/save", {
    method: "POST",
    body: { ...(input.data.churchId ? { churchId: input.data.churchId } : {}), draft },
  });
};

export const uploadBrandImageFn = (input: {
  data: {
    churchId?: string;
    slot: string;
    fileName: string;
    contentType: string;
    dataBase64: string;
  };
}): Promise<{ url: string; key: string }> =>
  apiRequest<{ url: string; key: string }>("/api/branding/upload", {
    method: "POST",
    body: input.data,
  });
