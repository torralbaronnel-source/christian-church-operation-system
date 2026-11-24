import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { LandingPageWorkspace } from "@/features/landing-page/LandingPageWorkspace";

export const Route = createFileRoute("/landing-page")({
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
  return (
    <>
      <PageHeader
        title="Landing Page"
        subtitle="The public website anyone sees when they open your church's address. Only what you publish here is shown."
      />
      <LandingPageWorkspace />
    </>
  );
}
