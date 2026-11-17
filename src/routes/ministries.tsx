import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { ministryDirectory } from "@/lib/ministry-directory";

export const Route = createFileRoute("/ministries")({
  head: () => ({
    meta: [
      { title: "Ministries — Church OS" },
      { name: "description", content: "Ministries, heads, rosters and serving lineups." },
      { property: "og:title", content: "Ministries — Church OS" },
      { property: "og:description", content: "Ministries, heads, rosters and serving lineups." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Ministries" subtitle="Open a ministry to view its schedules, member roster, leadership, and resources." />
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {ministryDirectory.map(({ id, name, description, icon: Icon }) => (
          <Link
            key={id}
            to="/ministries/$ministryId"
            params={{ ministryId: id }}
            className="flex min-w-0 items-center gap-3 border-b border-border bg-card px-3 py-3 transition-colors hover:bg-muted/50"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground">
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold text-foreground">{name}</span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">{description}</span>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
