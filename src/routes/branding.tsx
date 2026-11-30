import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { MobileSectionNav, mobileSectionNavItemClass } from "@/components/MobileSectionNav";
import { BrandingWorkspace } from "@/features/branding/BrandingWorkspace";
import { brandingSectionIds, brandingSections } from "@/lib/section-nav";

// The four appearance areas are picked from the side bar, so the open one is
// kept in the address and a shared link opens the same area.
const searchSchema = z.object({
  tab: z.enum(brandingSectionIds).optional().catch(undefined),
});

export const Route = createFileRoute("/branding")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Church branding — Church OS" },
      { name: "description", content: "Your church's logo, colours, sidebar style and wording." },
      { property: "og:title", content: "Church branding — Church OS" },
      {
        property: "og:description",
        content: "Your church's logo, colours, sidebar style and wording.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { tab = "assets" } = Route.useSearch();

  return (
    <>
      <PageHeader title="Church branding" subtitle="Configure your church's logo, colours and portal appearance." />
      <MobileSectionNav label="Church branding sections" activeId={tab}>
        {brandingSections.map((entry) => (
          <Link
            key={entry.id}
            to="/branding"
            search={(previous) => ({ ...previous, tab: entry.id === "assets" ? undefined : entry.id })}
            resetScroll={false}
            activeOptions={{ exact: true, includeSearch: true }}
            aria-current={tab === entry.id ? "page" : "false"}
            className={mobileSectionNavItemClass(tab === entry.id)}
          >
            <entry.icon className="h-4 w-4 shrink-0" />
            {entry.label}
          </Link>
        ))}
      </MobileSectionNav>
      <BrandingWorkspace tab={tab} />
    </>
  );
}
