import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { actingRoles } from "@/features/events/events-directory";
import { AttendanceDesk } from "@/features/events/AttendanceDesk";
import { RolePicker } from "@/features/events/events-ui";
import { useAuth } from "@/lib/auth-query";

const searchSchema = z.object({
  eventId: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/attendance")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Attendance — Church OS" },
      { name: "description", content: "Mark members present by QR scan or member search." },
      { property: "og:title", content: "Attendance — Church OS" },
      { property: "og:description", content: "Mark members present by QR scan or member search." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const auth = useAuth();
  const { eventId } = Route.useSearch();
  const [role, setRole] = useState("usher");

  return (
    <>
      <PageHeader title="Attendance" subtitle="Live check-in station — QR scan or search a member.">
        {!auth.authenticated && <RolePicker value={role} onChange={setRole} roles={actingRoles} />}
      </PageHeader>
      <AttendanceDesk eventId={eventId} role={role} />
    </>
  );
}
