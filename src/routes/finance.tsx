import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Info } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";
import { financeSectionIds, financeSections } from "@/lib/finance-sections";

const searchSchema = z.object({
  section: z.enum(financeSectionIds).optional().catch(undefined),
});

export const Route = createFileRoute("/finance")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Finance — Church OS" },
      { name: "description", content: "Tithes, offerings, donations, expenses, funds and budgets." },
      { property: "og:title", content: "Finance — Church OS" },
      { property: "og:description", content: "Tithes, offerings, donations, expenses, funds and budgets." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const kpis = ["Total income", "Total expenses", "Available balance", "Pending approvals"];

function Page() {
  const { section = "overview" } = Route.useSearch();
  const current = financeSections.find((s) => s.id === section) ?? financeSections[0]!;

  return (
    <>
      <PageHeader title={current.label} subtitle={current.description} />

      {current.id === "overview" && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map((k) => (
            <div key={k} className="rounded-lg border border-border bg-card p-3">
              <p className="text-[11px] font-medium text-muted-foreground">{k}</p>
              <p className="mt-1 text-lg font-semibold text-foreground">₱0.00</p>
            </div>
          ))}
        </div>
      )}

      {(current.id === "expenses" || current.id === "users") && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-accent p-3 text-xs text-accent-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Recording, approving and reconciling are separate permissions. The person who records an expense should not be its only approver.
          </span>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                {current.columns.map((c) => (
                  <th key={c} className="whitespace-nowrap px-3 py-2 text-left text-[11px] font-semibold text-muted-foreground">{c}</th>
                ))}
              </tr>
            </thead>
          </table>
        </div>
        <div className="p-2">
          <EmptyModule icon={current.icon} title="Nothing here yet" text={current.emptyText} />
        </div>
      </div>
    </>
  );
}
