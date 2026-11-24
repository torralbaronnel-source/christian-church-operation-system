import { apiRequest } from "@/lib/api-client";
import type { LandingResult } from "./landing-page.server";
import type { ChurchLandingPageChange, ChurchLandingPageData } from "./landing-page-directory";

// Client-callable functions for the Landing Page Studio, travelling to
// `ccos-api`. Same names and shapes as before, so no screen changed; the tenant
// and the `landing-page` permission are still resolved on the server.

type ChurchRef = { churchId?: string | null | undefined };

export const getLandingPageFn = (input?: { data?: ChurchRef }) =>
  apiRequest<ChurchLandingPageData>("/api/landing-page/read", {
    method: "POST",
    body: input?.data ?? {},
  });

export const saveLandingPageFn = (input: {
  data: { changes: ChurchLandingPageChange; churchId?: string | null | undefined };
}) =>
  apiRequest<LandingResult<ChurchLandingPageData>>("/api/landing-page/save", {
    method: "POST",
    body: input.data,
  });
