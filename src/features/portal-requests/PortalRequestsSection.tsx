import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  ClipboardList,
  Download,
  Inbox,
  MapPin,
  Phone,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CopyButton,
  EmptyState,
  Field,
  MetaPill,
  Mono,
  PageHeader,
  Panel,
  RowAction,
  Stat,
} from "@/components/dev/dev-ui";
import type { DevSearch } from "@/lib/dev-search";
import { requestStatusFilters } from "@/lib/dev-search";
import {
  filterPortalRequests,
  formatPhilippinePhone,
  isOpenRequest,
  moduleNames,
  portalRequestCounts,
  portalRequestStatusLabels,
  portalRequestStatusTones,
  type PortalRequestRecord,
} from "@/lib/portal-requests-directory";

// The console's Portal Requests desk: applications from `/get-started`, reviewed
// here and provisioned with one click.
//
// The component decides nothing: the API refuses every call without a platform
// staff session, and the row on screen only changes after the server answers.
// What lives here is the shape of the desk — counts, filters, the review drawer
// and the two confirmation dialogs.

type WriteResult = { ok: true } | { ok: false; error: string };

type ApproveOutcome =
  | { ok: true; church: { id: string; name: string; slug: string }; warning?: string }
  | { ok: false; error: string };

export function PortalRequestsSection({
  requests,
  search,
  onSearch,
  readOnly = false,
  onReview,
  onApprove,
  onReject,
  onOpenChurch,
}: {
  requests: PortalRequestRecord[] | null;
  search: DevSearch;
  onSearch: (patch: Partial<DevSearch>) => void;
  readOnly?: boolean;
  onReview: (
    id: string,
    patch: { status?: "pending" | "under_review" | "approved"; reviewerNotes?: string | null },
  ) => Promise<WriteResult>;
  onApprove: (
    id: string,
    input: { reviewerNotes: string | null; sendWelcomeEmail: boolean },
  ) => Promise<ApproveOutcome>;
  onReject: (id: string, input: { reason: string; notify: boolean }) => Promise<WriteResult>;
  onOpenChurch: (churchId: string) => void;
}) {
  const rows = requests ?? [];
  const counts = portalRequestCounts(rows);
  const visible = filterPortalRequests(rows, search.q, search.reqStatus);
  const selected = rows.find((row) => row.id === search.request) ?? null;

  if (requests === null) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Church Portal Requests"
          description="Applications from the website, waiting for a human to look at them."
        />
        <div className="rounded-lg border border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">
          Loading applications…
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Church Portal Requests"
        description="Review inbound church applications, verify their leadership, and provision portals in one click."
        actions={
          <Button
            size="sm"
            variant="outline"
            className="text-xs"
            onClick={() => exportCsv(visible)}
            disabled={visible.length === 0}
          >
            <Download className="mr-1 h-3.5 w-3.5" />
            Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Waiting for review" value={counts.pending} icon={Inbox} hint="Newest first" />
        <Stat label="Under review" value={counts.under_review} icon={Search} hint="Someone is checking" />
        <Stat label="Provisioned" value={counts.provisioned} icon={Check} hint="Live tenants" />
        <Stat label="Declined" value={counts.rejected} icon={X} hint="Spam or duplicate" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {requestStatusFilters.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => onSearch({ reqStatus: status })}
            aria-pressed={search.reqStatus === status}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              search.reqStatus === status
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {status === "all" ? "All applications" : portalRequestStatusLabels[status]}
            <span className={search.reqStatus === status ? "text-primary-foreground/70" : "text-muted-foreground"}>
              {counts[status]}
            </span>
          </button>
        ))}
        <span className="ml-auto text-[11px] text-muted-foreground">
          {visible.length} of {rows.length} shown
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {visible.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={rows.length === 0 ? "No applications yet" : "Nothing matches"}
            text={
              rows.length === 0
                ? "Applications sent from the website's Get started page land here."
                : `Nothing matches “${search.q}” with this status. Clear the filters to see every application.`
            }
            action={
              rows.length > 0 ? (
                <RowAction onClick={() => onSearch({ q: "", reqStatus: "all" })}>Clear filters</RowAction>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Church</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Requested address</th>
                  <th className="px-3 py-2 font-medium">Requester</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell">Size</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((row) => (
                  <tr key={row.id} className="group transition-colors hover:bg-muted/30">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSearch({ request: row.id })}
                        className="min-w-0 text-left"
                      >
                        <span className="block truncate font-medium group-hover:underline">{row.churchName}</span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {row.city}, {row.province}
                        </span>
                      </button>
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      <span className="font-mono text-[10px] text-muted-foreground">{row.portalUrl}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="block truncate">{row.requesterFullName}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">{row.requesterRole}</span>
                    </td>
                    <td className="hidden px-3 py-2.5 lg:table-cell">
                      <span className="text-[11px] text-muted-foreground">{row.approxCongregationSize}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${portalRequestStatusTones[row.status]}`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                        {portalRequestStatusLabels[row.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <RowAction onClick={() => onSearch({ request: row.id })}>
                        {isOpenRequest(row.status) ? "Review" : "Details"}
                      </RowAction>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <RequestDrawer
          key={selected.id}
          request={selected}
          readOnly={readOnly}
          onClose={() => onSearch({ request: "" })}
          onReview={onReview}
          onApprove={onApprove}
          onReject={onReject}
          onOpenChurch={onOpenChurch}
        />
      )}
    </div>
  );
}

/**
 * The review drawer.
 *
 * One application in full: who is asking, where they want to live, why they
 * want CCOS, and the two buttons that matter — provision it, or decline it.
 */
function RequestDrawer({
  request,
  readOnly,
  onClose,
  onReview,
  onApprove,
  onReject,
  onOpenChurch,
}: {
  request: PortalRequestRecord;
  readOnly: boolean;
  onClose: () => void;
  onReview: (
    id: string,
    patch: { status?: "pending" | "under_review" | "approved"; reviewerNotes?: string | null },
  ) => Promise<WriteResult>;
  onApprove: (
    id: string,
    input: { reviewerNotes: string | null; sendWelcomeEmail: boolean },
  ) => Promise<ApproveOutcome>;
  onReject: (id: string, input: { reason: string; notify: boolean }) => Promise<WriteResult>;
  onOpenChurch: (churchId: string) => void;
}) {
  const [notes, setNotes] = useState(request.reviewerNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sendWelcome, setSendWelcome] = useState(true);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(true);
  const [launched, setLaunched] = useState<{ id: string; name: string; slug: string } | null>(null);

  async function run(action: () => Promise<WriteResult>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error);
      return result.ok;
    } finally {
      setBusy(false);
    }
  }

  async function saveNotes(nextStatus?: "pending" | "under_review" | "approved") {
    const notesPatch = notes.trim() || null;
    const saved = await run(() =>
      onReview(request.id, nextStatus ? { status: nextStatus, reviewerNotes: notesPatch } : { reviewerNotes: notesPatch }),
    );
    if (saved) setNotice(nextStatus ? `Moved to ${portalRequestStatusLabels[nextStatus]}.` : "Notes saved.");
  }

  async function approve() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await onApprove(request.id, {
        reviewerNotes: notes.trim() || null,
        sendWelcomeEmail: sendWelcome,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setLaunched(result.church);
      setConfirming(false);
      setNotice(result.warning ?? null);
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    const saved = await run(() => onReject(request.id, { reason: reason.trim(), notify }));
    if (saved) {
      setDeclining(false);
      setNotice("Request declined.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-foreground/20" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Review ${request.churchName}`}
        className="relative flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-border bg-card"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b border-border bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Portal request
            </p>
            <h2 className="truncate text-sm font-semibold">{request.churchName}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${portalRequestStatusTones[request.status]}`}
              >
                {portalRequestStatusLabels[request.status]}
              </span>
              <Mono>{request.id}</Mono>
              <CopyButton value={request.portalUrl} label="Copy address" />
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-4 px-4 py-4 text-xs">
          {launched && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-800">
              <p className="font-semibold">{launched.name} is live on CCOS.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                  <a href={`https://${launched.slug}.coss.life`} target="_blank" rel="noreferrer">
                    <ArrowUpRight className="mr-1 h-3 w-3" />
                    Open church portal
                  </a>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  onClick={() => onOpenChurch(launched.id)}
                >
                  View in console
                </Button>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
              {error}
            </p>
          )}
          {notice && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              {notice}
            </p>
          )}

          <Panel title="Church profile & domain" padded>
            <dl className="space-y-1.5">
              <Row label="Church name" value={request.churchName} />
              <Row label="Requested address" value={request.portalUrl} mono />
              <Row label="Denomination / network" value={request.denominationOrNetwork || "Not given"} />
              <Row label="Location" value={`${request.city}, ${request.province}, ${request.country}`} />
              <Row label="Sent" value={new Date(request.createdAt).toLocaleString()} />
            </dl>
          </Panel>

          <Panel title="Requester & authority" padded>
            <dl className="space-y-1.5">
              <Row label="Full name" value={request.requesterFullName} />
              <Row label="Role claim" value={request.requesterRole} />
              <Row label="Email" value={request.requesterEmail} mono />
              <Row label="Mobile" value={formatPhilippinePhone(request.requesterPhone)} mono />
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                <a href={`mailto:${request.requesterEmail}?subject=${encodeURIComponent(`Your CCOS portal request for ${request.churchName}`)}`}>
                  <UserRound className="mr-1 h-3 w-3" />
                  Email the requester
                </a>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                <a href={`tel:${request.requesterPhone.replace(/\s/g, "")}`}>
                  <Phone className="mr-1 h-3 w-3" />
                  Call
                </a>
              </Button>
            </div>
          </Panel>

          <Panel title="Ministry & intent" padded>
            <dl className="space-y-1.5">
              <Row label="Congregation" value={request.approxCongregationSize} />
              <Row label="Using today" value={request.currentSystemUsed || "Not given"} />
              <Row label="Launch target" value={request.targetLaunchDate || "Not given"} />
            </dl>
            <p className="mt-3 text-[11px] font-medium text-foreground">Why they are applying</p>
            <p className="mt-1 whitespace-pre-line rounded-md border border-border bg-muted/30 p-2 text-[11px] text-muted-foreground">
              {request.requestReason}
            </p>
            <p className="mt-3 text-[11px] font-medium text-foreground">Modules they asked for</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {moduleNames(request.priorityModules).length === 0 ? (
                <span className="text-[11px] text-muted-foreground">None chosen — the basics are always enabled.</span>
              ) : (
                moduleNames(request.priorityModules).map((name) => <MetaPill key={name}>{name}</MetaPill>)
              )}
            </div>
          </Panel>

          {request.status === "rejected" && request.rejectionReason && (
            <Panel title="Declined" padded>
              <p className="text-[11px] text-muted-foreground">{request.rejectionReason}</p>
            </Panel>
          )}

          {request.provisionedChurchId && (
            <Panel title="Provisioned" padded>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  Tenant <span className="font-mono">{request.provisionedChurchId}</span>
                  {request.provisionedAt ? ` · ${new Date(request.provisionedAt).toLocaleString()}` : ""}
                </span>
                <RowAction onClick={() => onOpenChurch(request.provisionedChurchId ?? "")}>
                  Open in console
                </RowAction>
              </div>
            </Panel>
          )}

          <Panel title="Developer notes" description="Internal only — the church never sees this." padded>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              disabled={readOnly}
              placeholder="Verified through the church's Facebook page; pastor confirmed by phone."
              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                disabled={busy || readOnly}
                onClick={() => void saveNotes()}
              >
                Save notes
              </Button>
              {request.status !== "under_review" && isOpenRequest(request.status) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  disabled={busy || readOnly}
                  onClick={() => void saveNotes("under_review")}
                >
                  Mark under review
                </Button>
              )}
            </div>
          </Panel>

          {isOpenRequest(request.status) && !launched && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button size="sm" className="text-xs" disabled={busy || readOnly} onClick={() => setConfirming(true)}>
                <MapPin className="mr-1 h-3.5 w-3.5" />
                Approve & provision portal
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-xs text-rose-700"
                disabled={busy || readOnly}
                onClick={() => setDeclining(true)}
              >
                Decline request
              </Button>
            </div>
          )}
        </div>

        {confirming && (
          <Dialog title="Provision this church?" onClose={() => setConfirming(false)}>
            <dl className="space-y-1.5">
              <Row label="Tenant name" value={request.churchName} />
              <Row label="Domain" value={request.portalUrl} mono />
              <Row label="Initial admin" value={request.requesterFullName} />
              <Row label="Admin email" value={request.requesterEmail} mono />
            </dl>
            <p className="mt-3 rounded-md border border-border bg-muted/30 p-2 text-[11px] text-muted-foreground">
              The starter modules they chose are switched on, the finance accounts are seeded, and the admin is
              created in WorkOS and enrolled on the church roll — all in this one action.
            </p>
            <label className="mt-3 flex items-center gap-2 text-[11px]">
              <input
                type="checkbox"
                checked={sendWelcome}
                onChange={(event) => setSendWelcome(event.target.checked)}
                className="h-3.5 w-3.5"
              />
              Send the welcome email with a temporary password
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" className="text-xs" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button size="sm" className="text-xs" disabled={busy} onClick={() => void approve()}>
                {busy ? "Provisioning…" : "Confirm & launch tenant"}
              </Button>
            </div>
          </Dialog>
        )}

        {declining && (
          <Dialog title="Decline this request?" onClose={() => setDeclining(false)}>
            <Field label="Why is it declined?" id="decline-reason" hint="Kept with the request for the audit trail.">
              <Input
                id="decline-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Duplicate of an existing church, or the address is not available."
                className="h-8 text-xs"
              />
            </Field>
            <label className="mt-3 flex items-center gap-2 text-[11px]">
              <input
                type="checkbox"
                checked={notify}
                onChange={(event) => setNotify(event.target.checked)}
                className="h-3.5 w-3.5"
              />
              Email a short, polite decline
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" className="text-xs" onClick={() => setDeclining(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="text-xs"
                disabled={busy || reason.trim().length < 3}
                onClick={() => void decline()}
              >
                {busy ? "Declining…" : "Decline request"}
              </Button>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  );
}

function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-60 grid place-items-center p-4">
      <div className="absolute inset-0 bg-foreground/30" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative w-full max-w-md rounded-lg border border-border bg-card p-4 shadow-lg"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 break-words text-right text-[11px] font-medium ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

/** The table as a spreadsheet, so the team can sort it in Excel if it wants to. */
function exportCsv(rows: PortalRequestRecord[]) {
  const header = [
    "Request ID",
    "Church",
    "Requested address",
    "Requester",
    "Role",
    "Email",
    "Phone",
    "City",
    "Province",
    "Congregation",
    "Status",
    "Sent",
  ];
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = rows.map((row) =>
    [
      row.id,
      row.churchName,
      row.portalUrl,
      row.requesterFullName,
      row.requesterRole,
      row.requesterEmail,
      formatPhilippinePhone(row.requesterPhone),
      row.city,
      row.province,
      row.approxCongregationSize,
      portalRequestStatusLabels[row.status],
      row.createdAt,
    ]
      .map(cell)
      .join(","),
  );
  const blob = new Blob([[header.map(cell).join(","), ...lines].join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ccos-portal-requests-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
