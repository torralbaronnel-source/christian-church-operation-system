import { createFileRoute } from "@tanstack/react-router";
import { Wallet } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";

export const Route = createFileRoute("/finance")({
  head: () => ({
    meta: [
      { title: "Finance — Church OS" },
      { name: "description", content: "Tithes, offerings, expenses and budgets." },
      { property: "og:title", content: "Finance — Church OS" },
      { property: "og:description", content: "Tithes, offerings, expenses and budgets." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Finance" subtitle="Tithes, offerings, expenses and budgets." />
      <EmptyModule icon={Wallet} title="No records yet" text="Giving and expense records will appear here." />
    </>
  );
}
