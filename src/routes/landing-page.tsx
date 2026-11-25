import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { LandingPageWorkspace } from "@/features/landing-page/LandingPageWorkspace";
import { landingPageSectionIds } from "@/lib/section-nav";

// The six parts of the page are picked from the side bar, so the open one is
// kept in the address: a section can be linked to and survives a refresh.
const searchSchema = z.object({
  tab: z.enum(landingPageSectionIds).optional().catch(undefined),
});

export const Route = createFileRoute("/landing-page")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Landing Page — Your Church" },
      { name: "description", content: "Customize the public website your church's own address shows to visitors." },
      { property: "og:title", content: "Landing Page — Your Church" },
      { property: "og:description", content: "Customize the public website your church's own address shows to visitors." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPageRoute,
});

function LandingPageRoute() {
  const { tab = "hero" } = Route.useSearch();

  return (
    <>
      <PageHeader
        title="Landing Page"
        subtitle="The public website anyone sees when they open your church's address. Only what you publish here is shown."
      />
      <LandingPageWorkspace tab={tab} />
    </>
  );
}
