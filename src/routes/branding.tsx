import { createFileRoute } from "@tanstack/react-router";
import { BrandingWorkspace } from "@/features/branding/BrandingWorkspace";

export const Route = createFileRoute("/branding")({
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
  return <BrandingWorkspace />;
}
