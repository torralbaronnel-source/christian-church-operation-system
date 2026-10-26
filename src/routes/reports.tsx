import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ComingSoon } from "@/components/AppShell";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "Reports & Analytics — Koinonia Church CRM" },
      { name: "description", content: "Census, participation and attendance across your scope." },
      { property: "og:title", content: "Reports & Analytics — Koinonia Church CRM" },
      { property: "og:description", content: "Census, participation and attendance across your scope." },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Reports & Analytics" subtitle="Census, participation and attendance across your scope." />
      <ComingSoon items={['Reports Overview', 'Report Builder', 'Export History']} />
    </>
  );
}
