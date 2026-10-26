import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ComingSoon } from "@/components/AppShell";

export const Route = createFileRoute("/events")({
  head: () => ({
    meta: [
      { title: "Events & Activities — Koinonia Church CRM" },
      { name: "description", content: "Plan events at every level of the organization." },
      { property: "og:title", content: "Events & Activities — Koinonia Church CRM" },
      { property: "og:description", content: "Plan events at every level of the organization." },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Events & Activities" subtitle="Plan events at every level of the organization." />
      <ComingSoon items={['Calendar', 'Event Details', 'Registration List', 'Event History']} />
    </>
  );
}
