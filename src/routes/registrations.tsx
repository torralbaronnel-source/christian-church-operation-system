import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ComingSoon } from "@/components/AppShell";

export const Route = createFileRoute("/registrations")({
  head: () => ({
    meta: [
      { title: "Registrations & Approval — Koinonia Church CRM" },
      { name: "description", content: "Review public submissions, duplicates and imports." },
      { property: "og:title", content: "Registrations & Approval — Koinonia Church CRM" },
      { property: "og:description", content: "Review public submissions, duplicates and imports." },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Registrations & Approval" subtitle="Review public submissions, duplicates and imports." />
      <ComingSoon items={['Pending Submissions', 'Duplicate Review', 'Import Queue', 'Approval History']} />
    </>
  );
}
