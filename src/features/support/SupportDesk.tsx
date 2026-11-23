import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, MessageSquare, Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Empty, Notice } from "@/features/events/events-ui";
import { useActiveChurch } from "@/lib/active-church";
import { isDemoChurch } from "@/lib/demo-church";
import {
  createChurchTicketFn,
  listChurchTicketsFn,
  replyToOwnTicketFn,
} from "./support.functions";
import {
  firstTicketDraftError,
  formatTicketNumber,
  sortNewestFirst,
  ticketModuleLabels,
  ticketModules,
  ticketPriorities,
  ticketPriorityLabels,
  ticketStatusLabels,
  ticketTypeHints,
  ticketTypeLabels,
  ticketTypeLabelsShort,
  ticketTypes,
  type TicketDraft,
  type TicketRecord,
} from "./support-directory";

// The church-side support desk: raise a ticket, then follow the thread.
//
// Internal staff notes never arrive here — the server function removes them
// before the tickets leave the database layer.

type Pane = { kind: "list" } | { kind: "new" } | { kind: "open"; ticket: TicketRecord };

/** What the reporter's screen looked like, so staff do not have to ask. */
function captureContext(): string {
  if (typeof window === "undefined") return "";
  const screen = `${window.screen.width}x${window.screen.height}`;
  return JSON.stringify({ url: window.location.pathname, screen, browser: navigator.userAgent.slice(0, 160) });
}

export function SupportDesk({ canWrite }: { canWrite: boolean }) {
  const { churchId } = useActiveChurch();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [pane, setPane] = useState<Pane>({ kind: "list" });
  const [draft, setDraft] = useState<TicketDraft>({
    title: "",
    description: "",
    type: "bug",
    module: "general",
    priority: "normal",
  });
  const [reply, setReply] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    // Nothing is asked of the server until the acting church is known.
    if (!churchId) return;
    if (isDemoChurch(churchId)) {
      setTickets([]);
      setError(undefined);
      setLoading(false);
      return;
    }
    try {
      setTickets(sortNewestFirst(await listChurchTicketsFn({ data: { churchId } })));
      setError(undefined);
    } catch (loadError) {
      setTickets([]);
      setError(loadError instanceof Error ? loadError.message : "Could not load your tickets.");
    } finally {
      setLoading(false);
    }
  }, [churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    const message = firstTicketDraftError(draft);
    if (message) return setError(message);
    setBusy(true);
    setError(undefined);
    try {
      const result = await createChurchTicketFn({
        data: { churchId, draft: { ...draft, systemContext: captureContext() } },
      });
      if (!result.ok) return setError(result.error);
      setTickets((list) => sortNewestFirst([...list, result.data]));
      setNotice(`${formatTicketNumber(result.data.ticketNumber)} was sent to the support team.`);
      setDraft({ title: "", description: "", type: "bug", module: "general", priority: "normal" });
      setPane({ kind: "open", ticket: result.data });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not send the ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function addReply(ticket: TicketRecord) {
    if (!reply.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await replyToOwnTicketFn({
        data: { churchId, ticketId: ticket.id, message: reply.trim() },
      });
      if (!result.ok) return setError(result.error);
      setTickets((list) => list.map((row) => (row.id === result.data.id ? result.data : row)));
      setPane({ kind: "open", ticket: result.data });
      setReply("");
      setNotice("Your reply was added to the ticket.");
    } catch (replyError) {
      setError(replyError instanceof Error ? replyError.message : "Could not add your reply.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-xs text-muted-foreground">Loading your tickets…</p>;

  if (isDemoChurch(churchId)) {
    return (
      <Empty
        icon={LifeBuoy}
        title="Support is off in the demo church"
        text="Tickets go to the real support team, so they cannot be raised from the sample church on this device."
      />
    );
  }

  const openCount = tickets.filter((ticket) => ticket.status !== "resolved").length;

  return (
    <div className="space-y-4">
      {error && <Notice tone="red">{error}</Notice>}
      {notice && <Notice tone="blue">{notice}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          className="h-8 text-[12px]"
          disabled={!canWrite}
          onClick={() => { setPane({ kind: "new" }); setError(undefined); }}
        >
          <LifeBuoy className="mr-1.5 h-3.5 w-3.5" /> New ticket
        </Button>
        <p className="text-[11px] text-muted-foreground">
          {tickets.length} ticket{tickets.length === 1 ? "" : "s"} · {openCount} still open
        </p>
      </div>

      {pane.kind === "new" && (
        <div className="rounded-lg border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Report something or ask for help</h2>
          <p className="mt-1 text-[11px] text-muted-foreground">
            The screen you are on, your browser and your church are attached automatically.
          </p>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <label className="text-[11px] font-medium">
              What kind of report?
              <select
                className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                value={draft.type}
                onChange={(event) => setDraft({ ...draft, type: event.target.value as TicketDraft["type"] })}
              >
                {ticketTypes.map((value) => (
                  <option key={value} value={value}>{ticketTypeLabels[value]}</option>
                ))}
              </select>
              <span className="mt-1 block font-normal text-muted-foreground">{ticketTypeHints[draft.type]}</span>
            </label>
            <label className="text-[11px] font-medium">
              Which part?
              <select
                className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                value={draft.module}
                onChange={(event) => setDraft({ ...draft, module: event.target.value as TicketDraft["module"] })}
              >
                {ticketModules.map((value) => (
                  <option key={value} value={value}>{ticketModuleLabels[value]}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="mt-3 block text-[11px] font-medium">
            Title
            <Input
              className="mt-1 h-8 text-xs"
              value={draft.title}
              maxLength={120}
              placeholder="Short summary, e.g. Member search finds nothing"
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>

          <label className="mt-3 block text-[11px] font-medium">
            What happened?
            <Textarea
              className="mt-1 min-h-24 text-xs"
              value={draft.description}
              maxLength={4000}
              placeholder="What you did, what you expected, and what happened instead."
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>

          <label className="mt-3 block text-[11px] font-medium">
            How soon do you need it?
            <select
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
              value={draft.priority}
              onChange={(event) => setDraft({ ...draft, priority: event.target.value as TicketDraft["priority"] })}
            >
              {ticketPriorities.map((value) => (
                <option key={value} value={value}>{ticketPriorityLabels[value]}</option>
              ))}
            </select>
          </label>

          {draft.priority === "urgent" && (
            <p className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Urgent means the Sunday service is blocked. The team is alerted straight away.
            </p>
          )}

          <div className="mt-4 flex items-center gap-2">
            <Button size="sm" className="h-8 text-[12px]" disabled={busy} onClick={() => { void submit(); }}>
              {busy ? "Sending…" : "Send to support"}
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => setPane({ kind: "list" })}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {pane.kind === "open" && (
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-muted-foreground">{formatTicketNumber(pane.ticket.ticketNumber)}</p>
              <h2 className="mt-0.5 truncate text-sm font-semibold">{pane.ticket.title}</h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {ticketTypeLabelsShort[pane.ticket.type]} · {ticketModuleLabels[pane.ticket.module]} ·{" "}
                {ticketPriorityLabels[pane.ticket.priority]}
              </p>
            </div>
            <span className="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium">
              {ticketStatusLabels[pane.ticket.status]}
            </span>
          </div>

          <p className="mt-3 whitespace-pre-wrap text-[12px] leading-relaxed">{pane.ticket.description}</p>

          <div className="mt-4 space-y-2">
            {pane.ticket.messages.length === 0 && (
              <p className="text-[11px] text-muted-foreground">No replies yet — the team will answer here.</p>
            )}
            {pane.ticket.messages.map((message) => (
              <div
                key={message.id}
                className={`rounded-md border px-2.5 py-2 text-[11px] ${
                  message.senderType === "platform_staff"
                    ? "border-border bg-muted/40"
                    : "border-border bg-background"
                }`}
              >
                <p className="font-semibold">
                  {message.senderName}
                  <span className="ml-1 font-normal text-muted-foreground">
                    {message.senderType === "platform_staff" ? "· Support team" : "· Your church"}
                  </span>
                </p>
                <p className="mt-1 whitespace-pre-wrap">{message.message}</p>
              </div>
            ))}
          </div>

          {pane.ticket.status !== "resolved" && canWrite && (
            <div className="mt-4">
              <Textarea
                className="min-h-16 text-xs"
                placeholder="Add more detail for the team…"
                value={reply}
                maxLength={4000}
                onChange={(event) => setReply(event.target.value)}
              />
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" className="h-8 text-[12px]" disabled={busy || !reply.trim()} onClick={() => { void addReply(pane.ticket); }}>
                  <Send className="mr-1.5 h-3.5 w-3.5" /> {busy ? "Sending…" : "Add reply"}
                </Button>
                <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => { setPane({ kind: "list" }); setReply(""); }}>
                  Back to list
                </Button>
              </div>
            </div>
          )}

          {pane.ticket.status === "resolved" && (
            <div className="mt-4 flex items-center gap-2">
              <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
              <p className="text-[11px] text-muted-foreground">This ticket is resolved. Raise a new one if the issue returns.</p>
              <Button size="sm" variant="ghost" className="ml-auto h-8 text-[12px]" onClick={() => setPane({ kind: "list" })}>
                Back to list
              </Button>
            </div>
          )}
        </div>
      )}

      {pane.kind === "list" && (
        <div className="overflow-hidden rounded-lg border border-border">
          {tickets.length === 0 ? (
            <Empty
              icon={LifeBuoy}
              title="No tickets yet"
              text="When something breaks or you need a new module, raise a ticket and follow it here."
            />
          ) : (
            <table className="w-full text-left text-[12px]">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Ticket</th>
                  <th className="px-3 py-2 font-semibold">Title</th>
                  <th className="hidden px-3 py-2 font-semibold sm:table-cell">Kind</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr
                    key={ticket.id}
                    onClick={() => { setPane({ kind: "open", ticket }); setReply(""); setError(undefined); }}
                    className="cursor-pointer border-t border-border hover:bg-muted/30"
                  >
                    <td className="px-3 py-2 font-mono text-[11px]">{formatTicketNumber(ticket.ticketNumber)}</td>
                    <td className="px-3 py-2">
                      <span className="block max-w-[22rem] truncate">{ticket.title}</span>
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
        </div>
      )}
    </div>
  );
}
