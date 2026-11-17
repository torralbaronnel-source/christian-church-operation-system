import { createFileRoute } from "@tanstack/react-router";
import { HeartHandshake } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/pastoral-care")({
  head: () => ({
    meta: [
      { title: "Pastoral Care — Church OS" },
      { name: "description", content: "Prayer requests, visitations and follow-ups." },
      { property: "og:title", content: "Pastoral Care — Church OS" },
      { property: "og:description", content: "Prayer requests, visitations and follow-ups." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Pastoral Care" subtitle="Prayer requests, visitations and follow-ups." />
      <EmptyModule icon={HeartHandshake} title="No records yet" text="Prayer requests and care follow-ups will appear here." />
    </>
  );
}
