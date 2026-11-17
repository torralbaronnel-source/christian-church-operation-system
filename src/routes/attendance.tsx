import { createFileRoute } from "@tanstack/react-router";
import { UserCheck } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/attendance")({
  head: () => ({
    meta: [
      { title: "Attendance — Church OS" },
      { name: "description", content: "Service and ministry check-ins." },
      { property: "og:title", content: "Attendance — Church OS" },
      { property: "og:description", content: "Service and ministry check-ins." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Attendance" subtitle="Service and ministry check-ins." />
      <EmptyModule icon={UserCheck} title="No records yet" text="Check-ins for services and ministry gatherings will appear here." />
    </>
  );
}
