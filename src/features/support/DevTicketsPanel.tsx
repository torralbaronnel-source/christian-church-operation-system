import { useCallback, useEffect, useMemo, useState } from "react";
import { LifeBuoy, MessageSquare, Send, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, MetaPill, Panel, Stat } from "@/components/dev/dev-ui";
import {
  replyAsStaffFn,
  listAllTicketsFn,
  updateTicketFn,
} from "@/features/support/support.functions";
import {
  filterTickets,
  formatTicketNumber,
  sortForTriage,
  ticketCounts,
  ticketModuleLabels,
  ticketPriorityLabels,
  ticketPriorities,
  ticketStatusLabels,
  ticketStatuses,
  ticketTypeLabels,
  ticketTypeLabelsShort,
  ticketTypes,
  type TicketPriority,
  type TicketRecord,
  type TicketStatus,
  type TicketType,
} from "@/features/support/support-directory";

// The console triage desk: the whole platform's tickets in one queue, with a
// side inspection drawer. Staff replies are public; staff notes stay internal
// and never reach the church portal.

type Filters = {
  query: string;
  status: TicketStatus | "all";
  type: TicketType | "all";
  priority: TicketPriority | "all";
};

export function DevTicketsPanel({ readOnly }: { readOnly: boolean }) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [filters, setFilters] = useState<Filters>({ query: "", status: "all", type: "all", priority: "all" });
  const [open, setOpen] = useState<TicketRecord | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTickets(await listAllTicketsFn({ data: {} }));
      setError(undefined);
    } catch (loadError) {
      setTickets([]);
      setError(loadError instanceof Error ? loadError.message : "Could not load the tickets.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => ticketCounts(tickets), [tickets]);
  const queue = useMemo(
    () => sortForTriage(filterTickets(tickets, filters)),
    [tickets, filters],
  );

  function replace(next: TicketRecord) {
    setTickets((list) => list.map((row) => (row.id === next.id ? next : row)));
    setOpen((current) => (current && current.id === next.id ? next : current));
  }

  async function changeStatus(ticket: TicketRecord, status: TicketStatus) {
    setBusy(true);
    try {
      const result = await updateTicketFn({ data: { id: ticket.id, status } });
      if (!result.ok) return setError(result.error);
      replace(result.data);
      setError(undefined);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not move the ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function changePriority(ticket: TicketRecord, priority: TicketPriority) {
    setBusy(true);
    try {
      const result = await updateTicketFn({ data: { id: ticket.id, priority } });
      if (!result.ok) return setError(result.error);
      replace(result.data);
      setError(undefined);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not change the priority.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(ticket: TicketRecord) {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      const result = await replyAsStaffFn({ data: { id: ticket.id, reply: { message: reply.trim(), internal } } });
      if (!result.ok) return setError(result.error);
      replace(result.data);
      setReply("");
      setNotice(internal ? "Internal note saved — the church cannot see it." : "Reply sent to the church.");
      setError(undefined);
    } catch (replyError) {
      setError(replyError instanceof Error ? replyError.message : "Could not send the reply.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-xs text-muted-foreground">Loading tickets…</p>;

  return (
    <div className="space-y-4">
      {error && (
        <p className="flex items-start gap-2 rounded-md border border-border bg-card px-3 py-2 text-[11px]">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1">{error}</span>
        </p>
      )}
      {notice && (
        <p className="flex items-start gap-2 rounded-md border border-border bg-card px-3 py-2 text-[11px]">
          <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
          <span className="min-w-0 flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(undefined)} aria-label="Dismiss" className="shrink-0 text-muted-foreground hover:text-foreground">×</button>
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Urgent blockers" value={counts.urgent} hint="Sunday service blocked" icon={TriangleAlert} />
        <Stat label="Pending triage" value={counts.open} hint="New, untouched" icon={LifeBuoy} />
        <Stat label="In progress" value={counts.inProgress} hint="Someone is on it" icon={MessageSquare} />
        <Stat label="Resolved" value={counts.resolved} hint={`${counts.bugs} bugs · ${counts.ideas} ideas open`} icon={Send} />
      </div>

      <Panel title="Queue" description="Newest urgent first. Click a row to open the inspection drawer.">
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            className="h-8 w-48 text-xs"
            placeholder="Ticket, title or reporter…"
            value={filters.query}
            onChange={(event) => setFilters({ ...filters, query: event.target.value })}
          />
          <Select value={filters.status} onChange={(value) => setFilters({ ...filters, status: value as Filters["status"] })} options={[{ value: "all", label: "All statuses" }, ...ticketStatuses.map((value) => ({ value, label: ticketStatusLabels[value] }))]} />
          <Select value={filters.type} onChange={(value) => setFilters({ ...filters, type: value as Filters["type"] })} options={[{ value: "all", label: "All kinds" }, ...ticketTypes.map((value) => ({ value, label: ticketTypeLabels[value] }))]} />
          <Select value={filters.priority} onChange={(value) => setFilters({ ...filters, priority: value as Filters["priority"] })} options={[{ value: "all", label: "Any priority" }, ...ticketPriorities.map((value) => ({ value, label: ticketPriorityLabels[value] }))]} />
        </div>

        {queue.length === 0 ? (
          <EmptyState icon={LifeBuoy} title="No tickets match" text="Clear the filters, or wait for a church to raise one." />
        ) : (
          <table className="mt-3 w-full text-left text-[12px]">
            <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">Ticket</th>
                <th className="px-3 py-2 font-semibold">Title</th>
                <th className="hidden px-3 py-2 font-semibold md:table-cell">Reporter</th>
                <th className="hidden px-3 py-2 font-semibold sm:table-cell">Kind</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((ticket) => (
                <tr
                  key={ticket.id}
                  onClick={() => { setOpen(ticket); setReply(""); setInternal(false); }}
                  className="cursor-pointer border-t border-border hover:bg-muted/30"
                >
                  <td className="px-3 py-2 font-mono text-[11px]">{formatTicketNumber(ticket.ticketNumber)}</td>
                  <td className="px-3 py-2">
                    <span className="block max-w-[18rem] truncate">{ticket.title}</span>
                    <span className="block text-[10px] text-muted-foreground">{ticketModuleLabels[ticket.module]}</span>
                  </td>
                  <td className="hidden px-3 py-2 text-muted-foreground md:table-cell">
                    <span className="block max-w-[10rem] truncate">{ticket.createdByName}</span>
                  </td>
                  <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">{ticketTypeLabelsShort[ticket.type]}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] ${ticket.priority === "urgent" && ticket.status !== "resolved" ? "border-amber-400 bg-amber-50 text-amber-900" : "border-border"}`}>
                      {ticketStatusLabels[ticket.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div className="absolute inset-0 bg-foreground/20" onClick={() => setOpen(null)} aria-hidden />
          <aside className="relative flex h-full w-full max-w-md flex-col border-l border-border bg-card">
            <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{formatTicketNumber(open.ticketNumber)}</p>
                <h2 className="mt-0.5 text-sm font-semibold">{open.title}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <MetaPill>{ticketTypeLabelsShort[open.type]}</MetaPill>
                  <MetaPill>{ticketModuleLabels[open.module]}</MetaPill>
                  <MetaPill>{open.createdByName}</MetaPill>
                  {open.assignedStaffName && <MetaPill>{open.assignedStaffName}</MetaPill>}
                </div>
              </div>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setOpen(null)} aria-label="Close"><X className="h-4 w-4" /></Button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">What the church reported</p>
                <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed">{open.description}</p>
              </div>

              {open.systemContext && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">System context</p>
                  <p className="mt-1 break-all rounded-md border border-border bg-muted/40 px-2 py-1.5 font-mono text-[10px] text-muted-foreground">{open.systemContext}</p>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-[11px] font-medium">
                  Status
                  <Select value={open.status} disabled={readOnly || busy} onChange={(value) => { void changeStatus(open, value as TicketStatus); }} options={ticketStatuses.map((value) => ({ value, label: ticketStatusLabels[value] }))} />
                </label>
                <label className="text-[11px] font-medium">
                  Priority
                  <Select value={open.priority} disabled={readOnly || busy} onChange={(value) => { void changePriority(open, value as TicketPriority); }} options={ticketPriorities.map((value) => ({ value, label: ticketPriorityLabels[value] }))} />
                </label>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Thread</p>
                <div className="mt-1 space-y-2">
                  {open.messages.length === 0 && <p className="text-[11px] text-muted-foreground">No messages yet.</p>}
                  {open.messages.map((message) => (
                    <div key={message.id} className={`rounded-md border px-2.5 py-2 text-[11px] ${message.internal ? "border-dashed border-amber-400 bg-amber-50/60" : "border-border bg-background"}`}>
                      <p className="font-semibold">
                        {message.senderName}
                        <span className="ml-1 font-normal text-muted-foreground">
                          {message.internal ? "· Internal note" : message.senderType === "platform_staff" ? "· Support team" : "· Church"}
                        </span>
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{message.message}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <Textarea
                  className="min-h-20 text-xs"
                  placeholder={internal ? "Internal note — staff eyes only…" : "Reply the church will read in its portal…"}
                  value={reply}
                  maxLength={4000}
                  disabled={readOnly}
                  onChange={(event) => setReply(event.target.value)}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button size="sm" className="h-8 text-[12px]" disabled={readOnly || busy || !reply.trim()} onClick={() => { void sendReply(open); }}>
                    <Send className="mr-1.5 h-3.5 w-3.5" /> {busy ? "Sending…" : internal ? "Save internal note" : "Send to church"}
                  </Button>
                  <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} />
                    Internal note (hidden from the church)
                  </label>
                </div>
              </div>

              <p className="text-[10px] text-muted-foreground">
                Raised {open.createdAt} · {open.createdByEmail}
                {open.resolvedAt ? ` · Resolved ${open.resolvedAt}` : ""}
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function Select({
  value,
  onChange,
  options,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
