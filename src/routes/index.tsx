import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/AppShell";
import { statsQuery } from "@/lib/members";

export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(statsQuery()),
  head: () => ({
    meta: [
      { title: "Koinonia Church CRM — Overview" },
      { name: "description", content: "Membership, registrations, events and attendance across your church organization." },
      { property: "og:title", content: "Koinonia Church CRM — Overview" },
      { property: "og:description", content: "Membership, registrations, events and attendance across your church organization." },
    ],
  }),
  component: Index,
});

function Index() {
  const { data } = useSuspenseQuery(statsQuery());
  const cards = [
    { label: "Total members", value: data.total },
    { label: "Active", value: data.active },
    { label: "Awaiting approval", value: data.pending },
    { label: "Local churches", value: data.churches },
  ];
  return (
    <>
      <PageHeader title="Overview" subtitle="Your assigned scope at a glance">
        <Link to="/members" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          Open directory
        </Link>
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-border bg-card shadow-sm p-6">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{c.label}</p>
            <p className="mt-3 text-3xl font-semibold tracking-tight text-foreground">{c.value.toLocaleString()}</p>
          </div>
        ))}
      </div>
      <p className="mt-8 text-sm text-muted-foreground">Figures shown are sample data until the database is connected.</p>
    </>
  );
}
