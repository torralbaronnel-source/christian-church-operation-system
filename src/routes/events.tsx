import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { EventsWorkspace } from "@/features/events/EventsWorkspace";

export const Route = createFileRoute("/events")({
  head: () => ({
    meta: [
      { title: "Events — Church OS" },
      { name: "description", content: "Schedule services, conferences and gatherings, then take attendance." },
      { property: "og:title", content: "Events — Church OS" },
      { property: "og:description", content: "Schedule services, conferences and gatherings, then take attendance." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  // Scheduling rights are resolved on the server from the signed-in session. The
  // page no longer asks a visitor which role they are acting as.
  const role = "church-admin";

  return (
    <>
      <PageHeader title="Events" subtitle="Schedule services and gatherings, and open the check-in desk." />
      <EventsWorkspace role={role} />
    </>
  );
}
