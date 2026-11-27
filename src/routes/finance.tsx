import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  canReadFinanceSection, financeBreadcrumb, financeNav, financeNavGroupFor, financeSectionIds,
  financeSections, readableSectionsIn,
} from "@/lib/finance-sections";
import { FinanceWorkspace } from "@/features/finance/FinanceWorkspace";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";

const searchSchema = z.object({
  section: z.enum(financeSectionIds).optional().catch(undefined),
  // The tax door opens Financial Reports on its BIR side. It carries no grant of
  // its own, so the address says which door rather than inventing a ninth one.
  focus: z.enum(["tax"]).optional().catch(undefined),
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
  const { section = "overview", focus } = Route.useSearch();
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

  // Which of the five doors this address came through. Tax is a lens on Reports,
  // so it is named by the address rather than by a section of its own.
  const taxDoor = financeNav.find((group) => group.id === "tax");
  const door = focus === "tax" ? taxDoor : financeNavGroupFor(current.id);
  const areas = door ? readableSectionsIn(door, permissions) : [];
  const sectionLabel = trail.at(-1) ?? current.label;
  const crumb =
    door === undefined
      ? trail
      : areas.length > 1
        ? ["Finance", door.label, sectionLabel]
        : ["Finance", door.label];

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span>CCOS</span>
        {crumb.map((part, index) => (
          <span key={part} className="flex items-center gap-1.5">
            <span aria-hidden="true">›</span>
            <span className={index === crumb.length - 1 ? "font-medium text-foreground" : undefined}>{part}</span>
          </span>
        ))}
      </div>
      <PageHeader
        title={door?.label ?? current.label}
        subtitle={door?.description ?? current.description}
      />
      {/* One door can hold more than one area. The strip inside it names them, so
          Tithes and Donations sit under “Money received” instead of in the side bar. */}
      {door && !door.focus && areas.length > 1 && (
        <nav
          aria-label={`${door.label} — open an area`}
          className="mb-3 flex flex-wrap items-center gap-1 border-b border-border pb-2"
        >
          {areas.map((area) => (
            <Link
              key={area.id}
              to="/finance"
              search={{ section: area.id }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                area.id === current.id
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {area.label}
            </Link>
          ))}
        </nav>
      )}
      <FinanceWorkspace
        // Remount when the church or the door changes, so no other tenant's rows
        // linger on screen and the tax door opens on its own tab.
        key={`${churchId ?? "none"}:${focus ?? "none"}`}
        section={current.id}
        churchId={churchId}
        focus={focus}
        onSection={(next) =>
          void navigate({
            search: (prev) => ({
              ...prev,
              section: next === "overview" ? undefined : (next as typeof current.id),
              // Opening an area by name leaves the tax lens behind.
              focus: undefined,
            }),
            replace: true,
          })
        }
      />
    </>
  );
}
