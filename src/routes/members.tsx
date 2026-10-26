import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { membersQuery, type MemberStatus } from "@/lib/members";

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/members")({
  validateSearch: (s) => searchSchema.parse(s),
  loaderDeps: ({ search }) => norm(search),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(membersQuery(deps)),
  head: () => ({
    meta: [
      { title: "Member Directory — Koinonia Church CRM" },
      { name: "description", content: "Search and browse every member record within your assigned scope." },
      { property: "og:title", content: "Member Directory — Koinonia Church CRM" },
      { property: "og:description", content: "Search and browse every member record within your assigned scope." },
    ],
  }),
  component: Members,
  errorComponent: ({ error }) => <p role="alert" className="text-destructive">{error instanceof Error ? error.message : String(error)}</p>,
  notFoundComponent: () => <p>No members found.</p>,
});

function norm(s: z.infer<typeof searchSchema>) {
  return { page: s.page ?? 1, q: s.q ?? "", status: s.status ?? "" };
}

const statusStyle: Record<MemberStatus, string> = {
  Active: "bg-primary/10 text-primary",
  Pending: "bg-accent text-accent-foreground",
  Inactive: "bg-muted text-muted-foreground",
  Transferred: "bg-secondary text-secondary-foreground",
};

function Members() {
  const search = norm(Route.useSearch());
  const navigate = useNavigate({ from: "/members" });
  const qc = useQueryClient();
  const { data, isFetching } = useQuery(membersQuery(search));
  const [q, setQ] = useState(search.q);

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== search.q) navigate({ search: (p) => ({ ...p, q, page: 1 }), replace: true });
    }, 250);
    return () => clearTimeout(t);
  }, [q, search.q, navigate]);

  // Prefetch the next page so paging feels instant.
  useEffect(() => {
    if (data && data.page < data.pageCount) qc.prefetchQuery(membersQuery({ ...search, page: data.page + 1 }));
  }, [data, search, qc]);

  if (!data) return null;
  const go = (page: number) => navigate({ search: (p) => ({ ...p, page }) });

  return (
    <>
      <PageHeader title="Member Directory" subtitle={`${data.total.toLocaleString()} members in your scope`} />
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative flex-1 min-w-60">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email, church or ID"
            className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </label>
        <select
          value={search.status}
          onChange={(e) => navigate({ search: (p) => ({ ...p, status: e.target.value, page: 1 }) })}
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="">All statuses</option>
          {(["Active", "Pending", "Inactive", "Transferred"] as const).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className={`overflow-x-auto rounded-xl border border-border bg-card shadow-sm transition-opacity ${isFetching ? "opacity-70" : ""}`}>
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs font-medium text-muted-foreground">
            <tr>
              {["ID", "Name", "Home church", "Team / Batch", "Status", "Joined"].map((h) => (
                <th key={h} className="px-4 py-3 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((m) => (
              <tr key={m.id} className="border-t border-border hover:bg-muted/50">
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{m.id}</td>
                <td className="px-4 py-3">
                  <div className="font-medium text-foreground">{m.name}</div>
                  <div className="text-xs text-muted-foreground">{m.email}</div>
                </td>
                <td className="px-4 py-3">
                  <div>{m.church}</div>
                  <div className="text-xs text-muted-foreground">{m.district} · {m.region}</div>
                </td>
                <td className="px-4 py-3">{m.team}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusStyle[m.status]}`}>{m.status}</span>
                </td>
                <td className="px-4 py-3 text-muted-foreground">{m.joined}</td>
              </tr>
            ))}
            {data.rows.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">No members match your filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
        <span>Page {data.page} of {data.pageCount}</span>
        <div className="flex gap-2">
          <button disabled={data.page <= 1} onClick={() => go(data.page - 1)} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 disabled:opacity-40">
            <ChevronLeft className="h-4 w-4" /> Prev
          </button>
          <button disabled={data.page >= data.pageCount} onClick={() => go(data.page + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 disabled:opacity-40">
            Next <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );
}
