import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BrandingWorkspace } from "@/features/branding/BrandingWorkspace";
import { brandingSectionIds } from "@/lib/section-nav";

// The four appearance areas are picked from the side bar, so the open one is
// kept in the address and a shared link opens the same area.
const searchSchema = z.object({
  tab: z.enum(brandingSectionIds).optional().catch(undefined),
});

export const Route = createFileRoute("/branding")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Church branding — Church OS" },
      { name: "description", content: "Your church's logo, colours, sidebar style and wording." },
      { property: "og:title", content: "Church branding — Church OS" },
      {
        property: "og:description",
        content: "Your church's logo, colours, sidebar style and wording.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { tab = "assets" } = Route.useSearch();

  return <BrandingWorkspace tab={tab} />;
}
