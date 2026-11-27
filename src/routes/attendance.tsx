import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { AttendanceDesk } from "@/features/events/AttendanceDesk";

const searchSchema = z.object({
  eventId: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/attendance")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Attendance — Church OS" },
      { name: "description", content: "Take attendance for an event: check members in by QR or search, and see who is missing." },
      { property: "og:title", content: "Attendance — Church OS" },
      { property: "og:description", content: "Take attendance for an event: check members in by QR or search, and see who is missing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { eventId } = Route.useSearch();
  // The desk records who marked a check-in from the signed-in session on the
  // server. The page no longer offers a role picker, which only handed bots a
  // list of role names to try.
  const role = "church-admin";

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle="Mark who came, see who is missing, and know how full the room is."
      />
      <AttendanceDesk eventId={eventId} role={role} />
    </>
  );
}
