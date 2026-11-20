import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { actingRoles } from "@/features/events/events-directory";
import { EventsWorkspace } from "@/features/events/EventsWorkspace";
import { RolePicker } from "@/features/events/events-ui";
import { useAuth } from "@/lib/auth-query";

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
  const auth = useAuth();
  // No auth session yet: the page asks which role is operating it, so the
  // "Church Admin schedules, ushers check in" rules can be exercised.
  const [role, setRole] = useState("church-admin");

  return (
    <>
      <PageHeader title="Events" subtitle="Schedule services and gatherings, and open the check-in desk.">
        {!auth.authenticated && <RolePicker value={role} onChange={setRole} roles={actingRoles} />}
      </PageHeader>
      <EventsWorkspace role={role} />
    </>
  );
}
