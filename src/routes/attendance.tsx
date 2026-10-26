import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Check, Search } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { eventQuery, ALL_EVENTS } from "@/lib/events";
import { membersQuery } from "@/lib/members";

const searchSchema = z.object({
  event: z.string().optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/attendance")({
  validateSearch: (s) => searchSchema.parse(s),
  loaderDeps: ({ search }) => ({ event: search.event ?? ALL_EVENTS[0]!.id, q: search.q ?? "" }),
  loader: ({ context, deps }) => {
    context.queryClient.ensureQueryData(eventQuery(deps.event));
    context.queryClient.ensureQueryData(membersQuery({ page: 1, q: deps.q, status: "Active" }));
  },
  head: () => ({
    meta: [
      { title: "Attendance Check-in — Koinonia Church CRM" },
      { name: "description", content: "Check members in for services and events in seconds." },
      { property: "og:title", content: "Attendance Check-in — Koinonia Church CRM" },
      { property: "og:description", content: "Check members in for services and events in seconds." },
    ],
  }),
  component: Attendance,
});

function Attendance() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/attendance" });
  const eventId = search.event ?? ALL_EVENTS[0]!.id;
  const { data: event } = useSuspenseQuery(eventQuery(eventId));
  const { data: members } = useSuspenseQuery(membersQuery({ page: 1, q: search.q ?? "", status: "Active" }));
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [q, setQ] = useState(search.q ?? "");

  const toggle = (id: string) =>
    setPresent((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <>
      <PageHeader title="Attendance" subtitle={`${event.title} · ${event.church} · ${event.date}`}>
        <select
          value={eventId}
          onChange={(e) => { setPresent(new Set()); navigate({ search: (s) => ({ ...s, event: e.target.value }) }); }}
          className="rounded-md border border-input bg-card px-3 py-2 text-sm"
        >
          {ALL_EVENTS.map((e) => <option key={e.id} value={e.id}>{e.date} — {e.title}</option>)}
        </select>
      </PageHeader>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        {[["Checked in", present.size], ["Expected", event.registered], ["Rate", `${Math.round((present.size / Math.max(1, event.registered)) * 100)}%`]].map(([l, v]) => (
          <div key={l} className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{l}</p>
            <p className="mt-2 text-2xl font-semibold text-foreground">{v}</p>
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => { e.preventDefault(); navigate({ search: (s) => ({ ...s, q: q || undefined }) }); }}
        className="mb-4 flex items-center gap-2 rounded-lg border border-input bg-card px-3"
      >
        <Search className="h-4 w-4 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a member and press Enter" className="h-10 flex-1 bg-transparent text-sm outline-none" />
      </form>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {members.rows.map((m) => {
          const on = present.has(m.id);
          return (
            <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{m.name}</p>
                <p className="truncate text-xs text-muted-foreground">{m.church} · {m.team}</p>
              </div>
              <button
                onClick={() => toggle(m.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${on ? "bg-primary text-primary-foreground" : "border border-border text-foreground hover:bg-muted"}`}
              >
                {on && <Check className="h-4 w-4" />}{on ? "Present" : "Check in"}
              </button>
            </div>
          );
        })}
        {members.rows.length === 0 && <p className="p-6 text-sm text-muted-foreground">No members match.</p>}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Sample data — check-ins aren't saved until the database is connected.</p>
    </>
  );
}
