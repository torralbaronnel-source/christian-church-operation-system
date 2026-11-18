import { useState } from "react";
import { ChevronDown, History, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, Panel } from "@/components/dev/dev-ui";
import type { DevSearch } from "@/lib/dev-search";
import {
  actionTone,
  auditFilters,
  auditEntityLabels,
  describeChange,
  type AuditEntry,
} from "./audit-directory";

// The `/dev` audit trail: every logged change, newest first, filterable.

export function AuditLogSection({
  entries,
  search,
  onSearch,
}: {
  entries: AuditEntry[];
  search: DevSearch;
  onSearch: (patch: Partial<DevSearch>) => void;
}) {
  const visible = auditFilters(entries, search.q, search.auditAction);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit log"
        description="Every change the console made, with the before and after state. Append-only — nothing here is edited or deleted."
      />

      <Panel
        title="Recent changes"
        description={`${visible.length} of ${entries.length} entries`}
        padded={false}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search.q}
                onChange={(event) => onSearch({ q: event.target.value })}
                placeholder="Search summary, actor, ID…"
                aria-label="Search audit log"
                className="h-8 w-52 pl-7 text-xs"
              />
            </div>
            <select
              value={search.auditAction}
              onChange={(event) =>
                onSearch({ auditAction: event.target.value as DevSearch["auditAction"] })
              }
              aria-label="Filter by action"
              className="h-8 rounded-md border border-border bg-background px-2 text-[11px]"
            >
              <option value="all">All actions</option>
              <option value="create">Created</option>
              <option value="update">Updated</option>
              <option value="delete">Deleted</option>
            </select>
          </div>
        }
      >
        {visible.length === 0 ? (
          <EmptyState
            icon={History}
            title={entries.length === 0 ? "Nothing logged yet" : "Nothing matches that filter"}
            text={
              entries.length === 0
                ? "Add, edit or delete a person in the People Desk and the change appears here."
                : "Clear the search or pick another action."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((entry) => {
              const changed = describeChange(entry.before, entry.after);
              const expanded = open === entry.id;
              return (
                <li key={entry.id} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${actionTone[entry.action]}`}
                    >
                      {entry.action}
                    </span>
                    <span className="min-w-0 flex-1 text-[11px] font-medium">{entry.summary}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {auditEntityLabels[entry.entity] ?? entry.entity} ·{" "}
                      <span className="font-mono">{entry.entityId}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpen(expanded ? null : entry.id)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-border px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                      aria-expanded={expanded}
                      aria-label={`Show details for ${entry.summary}`}
                    >
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`}
                      />
                      details
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {entry.createdAt} · by {entry.actor}
                    {changed.length > 0 && ` · ${changed.join(", ")}`}
                  </p>

                  {expanded && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <Snapshot label="Before" value={entry.before} />
                      <Snapshot label="After" value={entry.after} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Snapshot({
  label,
  value,
}: {
  label: string;
  value: Record<string, unknown> | undefined;
}) {
  return (
    <div className="rounded-md border border-border bg-muted/30 p-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      {!value ? (
        <p className="mt-1 text-[10px] text-muted-foreground">—</p>
      ) : (
        <dl className="mt-1 space-y-0.5">
          {Object.entries(value).map(([key, raw]) => (
            <div key={key} className="flex gap-2 text-[10px]">
              <dt className="w-20 shrink-0 text-muted-foreground">{key}</dt>
              <dd className="min-w-0 truncate">{String(raw ?? "—")}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
