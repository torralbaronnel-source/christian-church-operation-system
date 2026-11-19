import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { financeSectionIds, financeSections } from "@/lib/finance-sections";
import { FinanceWorkspace } from "@/features/finance/FinanceWorkspace";
import { useActiveChurch } from "@/lib/active-church";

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

function Page() {
  const { section = "overview" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { churchId } = useActiveChurch();
  const current = financeSections.find((s) => s.id === section) ?? financeSections[0]!;

  return (
    <>
      <PageHeader title={current.label} subtitle={current.description} />
      <FinanceWorkspace
        // Remount when the church changes, so no other tenant's rows linger on screen.
        key={churchId ?? "none"}
        section={current.id}
        churchId={churchId}
        onSection={(next) =>
          void navigate({
            search: (prev) => ({ ...prev, section: next === "overview" ? undefined : (next as typeof current.id) }),
            replace: true,
          })
        }
      />
    </>
  );
}
