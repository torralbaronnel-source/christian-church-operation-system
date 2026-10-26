import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { eventsQuery, EVENT_TYPES } from "@/lib/events";

const searchSchema = z.object({ type: z.string().optional().catch(undefined) });

export const Route = createFileRoute("/events")({
  validateSearch: (s) => searchSchema.parse(s),
  loaderDeps: ({ search }) => ({ type: search.type ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(eventsQuery(deps)),
  head: () => ({
    meta: [
      { title: "Events & Activities — Koinonia Church CRM" },
      { name: "description", content: "Upcoming services, youth nights, outreach and trainings across your churches." },
      { property: "og:title", content: "Events & Activities — Koinonia Church CRM" },
      { property: "og:description", content: "Upcoming services, youth nights, outreach and trainings across your churches." },
    ],
  }),
  component: Events,
});

function Events() {
  const { type } = Route.useSearch();
  const { data } = useSuspenseQuery(eventsQuery({ type: type ?? "" }));
  const chips = ["", ...EVENT_TYPES];
  return (
    <>
      <PageHeader title="Events & Activities" subtitle={`${data.length} upcoming events`} />
      <div className="mb-6 flex flex-wrap gap-2">
        {chips.map((c) => (
          <Link
            key={c || "all"}
            to="/events"
            search={c ? { type: c } : {}}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${(type ?? "") === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
          >
            {c || "All"}
          </Link>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.map((e) => {
          const pct = Math.min(100, Math.round((e.registered / e.capacity) * 100));
          return (
            <div key={e.id} className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">{e.type}</span>
                <span className="text-xs text-muted-foreground">{e.id}</span>
              </div>
              <h3 className="mt-3 text-lg font-semibold text-foreground">{e.title}</h3>
              <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{new Date(e.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</p>
                <p className="flex items-center gap-2"><Clock className="h-4 w-4" />{e.time}</p>
                <p className="flex items-center gap-2"><MapPin className="h-4 w-4" />{e.church}</p>
              </div>
              <div className="mt-4">
                <div className="flex justify-between text-xs text-muted-foreground"><span>{e.registered} / {e.capacity} registered</span><span>{pct}%</span></div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
              </div>
              <Link to="/attendance" search={{ event: e.id }} className="mt-4 rounded-md border border-border px-3 py-2 text-center text-sm font-medium text-foreground hover:bg-muted">
                Take attendance
              </Link>
            </div>
          );
        })}
      </div>
    </>
  );
}
