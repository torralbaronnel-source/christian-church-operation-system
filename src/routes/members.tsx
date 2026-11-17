import { createFileRoute } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/members")({
  head: () => ({
    meta: [
      { title: "Members — Church OS" },
      { name: "description", content: "Member profiles, families and permanent QR IDs." },
      { property: "og:title", content: "Members — Church OS" },
      { property: "og:description", content: "Member profiles, families and permanent QR IDs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Members" subtitle="Member profiles, families and permanent QR IDs." />
      <EmptyModule icon={Users} title="No records yet" text="Members you add will appear here with their permanent QR ID." />
    </>
  );
}
