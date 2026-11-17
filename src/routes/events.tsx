import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/events")({
  head: () => ({
    meta: [
      { title: "Events — Church OS" },
      { name: "description", content: "Church calendar and weekly service slots." },
      { property: "og:title", content: "Events — Church OS" },
      { property: "og:description", content: "Church calendar and weekly service slots." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Events" subtitle="Church calendar and weekly service slots." />
      <EmptyModule icon={CalendarDays} title="No records yet" text="Scheduled services and events will appear here." />
    </>
  );
}
