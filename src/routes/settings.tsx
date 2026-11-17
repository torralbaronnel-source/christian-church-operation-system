import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Church OS" },
      { name: "description", content: "Church profile, branding, terminology and domain." },
      { property: "og:title", content: "Settings — Church OS" },
      { property: "og:description", content: "Church profile, branding, terminology and domain." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Church profile, branding, terminology and domain." />
      <EmptyModule icon={Settings} title="No records yet" text="Church profile and branding options will appear here." />
    </>
  );
}
