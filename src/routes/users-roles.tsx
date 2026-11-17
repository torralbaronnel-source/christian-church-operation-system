import { createFileRoute } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/users-roles")({
  head: () => ({
    meta: [
      { title: "Users & Roles — Church OS" },
      { name: "description", content: "Custom roles with read, write and delete access per module." },
      { property: "og:title", content: "Users & Roles — Church OS" },
      { property: "og:description", content: "Custom roles with read, write and delete access per module." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Users & Roles" subtitle="Custom roles with read, write and delete access per module." />
      <EmptyModule icon={ShieldCheck} title="No records yet" text="Roles and module permissions you create will appear here." />
    </>
  );
}
