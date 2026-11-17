import { createFileRoute } from "@tanstack/react-router";
import { Church } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/ministries")({
  head: () => ({
    meta: [
      { title: "Ministries — Church OS" },
      { name: "description", content: "Ministries, heads, rosters and serving lineups." },
      { property: "og:title", content: "Ministries — Church OS" },
      { property: "og:description", content: "Ministries, heads, rosters and serving lineups." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Ministries" subtitle="Ministries, heads, rosters and serving lineups." />
      <EmptyModule icon={Church} title="No records yet" text="Create ministries like Worship, Tech or Kids to manage their rosters and calendars." />
    </>
  );
}
