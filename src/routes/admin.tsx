import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, ComingSoon } from "@/components/AppShell";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Users, Roles & Audit — Koinonia Church CRM" },
      { name: "description", content: "Manage leaders, role assignments and audit logs." },
      { property: "og:title", content: "Users, Roles & Audit — Koinonia Church CRM" },
      { property: "og:description", content: "Manage leaders, role assignments and audit logs." },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Users, Roles & Audit" subtitle="Manage leaders, role assignments and audit logs." />
      <ComingSoon items={['User Management', 'Role Assignments', 'Organization Tree', 'Audit Logs', 'System Settings']} />
    </>
  );
}
