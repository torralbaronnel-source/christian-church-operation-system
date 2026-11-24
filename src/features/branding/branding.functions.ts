import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { brandingDraftSchema, logoSlotFields, type ChurchBranding } from "./branding-directory";
import { getBranding, saveBranding, uploadBrandImage, type BrandingResult } from "./branding.server";

// Client-callable branding functions. Shape validation lives here; tenancy and
// permissions live in branding.server.ts through the shared portal guard.

const churchInput = z.object({ churchId: z.string().optional() });

export const getBrandingFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<ChurchBranding> => getBranding(data.churchId));

export const saveBrandingFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ draft: brandingDraftSchema }).parse(data))
  .handler(async ({ data }): Promise<BrandingResult<ChurchBranding>> => saveBranding(data.churchId, data.draft));

const slots = logoSlotFields.map((field) => field.key);

export const uploadBrandImageFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput
      .extend({
        slot: z.enum(slots as [string, ...string[]]),
        fileName: z.string().trim().min(1).max(160),
        contentType: z.string().trim().min(1),
        dataBase64: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ url: string; key: string }> =>
    uploadBrandImage(data.churchId, data.slot, data.fileName, data.contentType, data.dataBase64),
  );
