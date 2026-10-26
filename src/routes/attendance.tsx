import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ComingSoon } from "@/components/AppShell";

export const Route = createFileRoute("/attendance")({
  head: () => ({
    meta: [
      { title: "Attendance — Koinonia Church CRM" },
      { name: "description", content: "Check members in and keep attendance accurate." },
      { property: "og:title", content: "Attendance — Koinonia Church CRM" },
      { property: "og:description", content: "Check members in and keep attendance accurate." },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Attendance" subtitle="Check members in and keep attendance accurate." />
      <ComingSoon items={['Check-in Screen', 'Attendance Sheet', 'Attendance Corrections', 'Event Summary']} />
    </>
  );
}
