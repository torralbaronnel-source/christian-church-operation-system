import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  canReadFinanceSection, financeBreadcrumb, financeSectionIds, financeSections,
} from "@/lib/finance-sections";
import { FinanceWorkspace } from "@/features/finance/FinanceWorkspace";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";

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
  const auth = useAuth();
  const current = financeSections.find((s) => s.id === section) ?? financeSections[0]!;

  // Each sub-module asks for its own read grant. Hiding the link is not enough:
  // a typed address has to hit the same boundary.
  const permissions = auth.authenticated ? auth.user.permissions : null;
  const allowed = canReadFinanceSection(current.id, permissions);

  if (!allowed) {
    return (
      <>
        <PageHeader title="Finance" subtitle="This part of Finance is not open to your role." />
        <div className="rounded-lg border border-border bg-card px-6 py-12 text-center">
          <p className="text-sm font-semibold text-foreground">
            {current.label} is outside your access
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            Your role can open Finance, but not this section. Ask a church administrator to grant it in User
            Management if you need it for your work.
          </p>
          <Button
            size="sm"
            className="mt-4 text-xs"
            onClick={() => void navigate({ search: { section: undefined }, replace: true })}
          >
            Back to Finance Overview
          </Button>
        </div>
      </>
    );
  }

  const trail = financeBreadcrumb(current.id);

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span>CCOS</span>
        {trail.map((part, index) => (
          <span key={part} className="flex items-center gap-1.5">
            <span aria-hidden="true">›</span>
            <span className={index === trail.length - 1 ? "font-medium text-foreground" : undefined}>{part}</span>
          </span>
        ))}
      </div>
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
