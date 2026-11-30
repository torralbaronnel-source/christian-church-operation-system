import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import {
  BookOpen,
  Check,
  ClipboardCopy,
  Flame,
  HandHeart,
  Lock,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { EmptyModule, PageHeader } from "@/components/AppShell";
import { MobileSectionNav, mobileSectionNavItemClass } from "@/components/MobileSectionNav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useActiveChurch } from "@/lib/active-church";
import {
  agreementLine,
  categoryLabel,
  displayNameFor,
  isUrgent,
  prayerCategories,
  prayerPromises,
  prayerTabs,
  prayerTierInfo,
  tierOfTab,
  tierPromise,
  type PrayerRecord,
  type PrayerTab,
  type PrayerTier,
} from "@/features/prayer/prayer-directory";
import {
  listPrayerTabFn,
  prayerSheetFn,
  prayForRequestFn,
  recordPraiseReportFn,
  savePrayerPastoralNoteFn,
  setPrayerApprovalFn,
  submitPrayerRequestFn,
} from "@/features/prayer/prayer.functions";
import { prayerSections } from "@/lib/section-nav";

const searchSchema = z.object({ tab: z.enum(prayerTabs).optional() });

export const Route = createFileRoute("/prayer")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Prayer Requests — Church OS" },
      { name: "description", content: "The public prayer wall, the prayer warriors and the pastors-only vault." },
      { property: "og:title", content: "Prayer Requests — Church OS" },
      { property: "og:description", content: "Carry the church's prayer needs in one place, at three levels of confidence." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

type Wall = { rows: PrayerRecord[]; error?: string };

const tabMeta: Record<PrayerTab, { label: string; icon: typeof Flame }> = {
  public: { label: "Public wall", icon: Sparkles },
  intercessory: { label: "Prayer warriors", icon: Lock },
  pastors: { label: "Pastors only", icon: ShieldCheck },
};

function Page() {
  const active = useActiveChurch();
  const { tab = "public" } = Route.useSearch();
  const [walls, setWalls] = useState<Record<PrayerTab, Wall>>({
    public: { rows: [] },
    intercessory: { rows: [] },
    pastors: { rows: [] },
  });
  const [loading, setLoading] = useState(true);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [sheet, setSheet] = useState<{ open: boolean; text: string; error: string; busy: boolean }>({
    open: false,
    text: "",
    error: "",
    busy: false,
  });

  /**
   * Each wall is asked for on its own, because each is guarded on its own: being
   * refused the pastors' vault must not empty the public wall beside it.
   */
  const load = useCallback(async () => {
    setLoading(true);
    const answers = await Promise.all(
      prayerTabs.map(async (which) => {
        let wall: Wall;
        try {
          const result = await listPrayerTabFn({
            data: { churchId: active.churchId ?? undefined, tab: which },
          });
          wall = result.ok ? { rows: result.data } : { rows: [], error: result.error };
        } catch (cause) {
          wall = { rows: [], error: cause instanceof Error ? cause.message : "Could not load this wall." };
        }
        return { which, wall };
      }),
    );
    const next: Record<PrayerTab, Wall> = { public: { rows: [] }, intercessory: { rows: [] }, pastors: { rows: [] } };
    for (const answer of answers) next[answer.which] = answer.wall;
    setWalls(next);
    setLoading(false);
  }, [active.churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = walls[tab];
  const counts = {
    public: walls.public.rows.length,
    intercessory: walls.intercessory.rows.length,
    pastors: walls.pastors.rows.length,
  };

  const openSheet = async () => {
    setSheet({ open: true, text: "", error: "", busy: true });
    try {
      const result = await prayerSheetFn({ data: { churchId: active.churchId ?? undefined } });
      if (!result.ok) setSheet({ open: true, text: "", error: result.error, busy: false });
      else setSheet({ open: true, text: result.data.text, error: "", busy: false });
    } catch (cause) {
      setSheet({ open: true, text: "", error: cause instanceof Error ? cause.message : "Could not build the sheet.", busy: false });
    }
  };

  return (
    <>
      <PageHeader
        title="Prayer Requests"
        subtitle="Three walls, one church. A need sent to the pastors never appears on the public wall."
      />

      <MobileSectionNav label="Prayer request sections" activeId={tab}>
        {prayerSections.map((entry) => (
          <Link
            key={entry.id}
            to="/prayer"
            search={(previous) => ({ ...previous, tab: entry.id === "public" ? undefined : entry.id })}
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

      {/* The three walls are picked from the side bar, so this row only carries
          the wall's own name and the actions that belong to it. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          {tabMeta[tab].label}
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {walls[tab].error ? "–" : counts[tab]}
          </span>
        </p>
        <span className="ml-auto flex items-center gap-2">
          {tab !== "public" ? (
            <Button size="sm" variant="outline" onClick={() => void openSheet()}>
              <Printer className="h-3.5 w-3.5" />
              Prayer sheet
            </Button>
          ) : null}
          <Button size="sm" onClick={() => setSubmitOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Submit prayer request
          </Button>
        </span>
      </div>

      {loading ? (
        <p className="py-6 text-xs text-muted-foreground">Loading the prayer walls…</p>
      ) : current.error ? (
        <Card>
          <CardContent className="flex items-start gap-3 py-5 text-xs">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-medium">This wall is closed to your role</p>
              <p className="mt-1 text-muted-foreground">{current.error}</p>
              <p className="mt-2 text-muted-foreground">
                Ask your church administrator for the grant that matches this wall. The other walls stay open to you.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : current.rows.length === 0 ? (
        <EmptyModule
          icon={HandHeart}
          title="No requests on this wall yet"
          text={tab === "public" ? "Send the first need, or share the church website so the community can." : "Nothing is waiting here right now."}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {current.rows.map((record) => (
            <PrayerCard
              key={record.id}
              record={record}
              tier={tierOfTab(tab)}
              churchId={active.churchId ?? undefined}
              onChanged={() => void load()}
            />
          ))}
        </div>
      )}

      <SubmitDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        churchId={active.churchId ?? undefined}
        defaultTier={tierOfTab(tab)}
        onSaved={() => {
          setSubmitOpen(false);
          void load();
        }}
      />

      <SheetDialog
        open={sheet.open}
        busy={sheet.busy}
        text={sheet.text}
        error={sheet.error}
        onClose={() => setSheet({ open: false, text: "", error: "", busy: false })}
      />
    </>
  );
}

/** `3 days ago`, from the timestamp SQLite wrote. */
function timeAgo(raw: string): string {
  const when = new Date(raw.includes("T") ? raw : raw.replace(" ", "T")).getTime();
  if (Number.isNaN(when)) return "";
  const minutes = Math.round((Date.now() - when) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function PrayerCard({
  record,
  tier,
  churchId,
  onChanged,
}: {
  record: PrayerRecord;
  tier: PrayerTier;
  churchId: string | undefined;
  onChanged: () => void;
}) {
  const [count, setCount] = useState(record.prayerCount);
  const [prayed, setPrayed] = useState(Boolean(record.prayedByMe));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [verseOpen, setVerseOpen] = useState(false);
  const [praiseOpen, setPraiseOpen] = useState(false);
  const [praise, setPraise] = useState("");
  const [pastoralOpen, setPastoralOpen] = useState(false);
  const [pastoralNotes, setPastoralNotes] = useState(record.pastoralNotes ?? "");
  const [error, setError] = useState("");

  const answered = record.status === "answered";

  const pray = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await prayForRequestFn({ data: { churchId, id: record.id } });
      if (!result.ok) { setError(result.error); return; }
      setCount(result.data.prayerCount);
      setPrayed(true);
      setNote(result.data.alreadyPrayed ? "You already prayed for this one." : agreementLine(result.data.prayerCount));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record that you prayed.");
    } finally {
      setBusy(false);
    }
  };

  const savePraise = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await recordPraiseReportFn({ data: { churchId, id: record.id, praiseReport: praise } });
      if (!result.ok) { setError(result.error); return; }
      setPraiseOpen(false);
      setPraise("");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the praise report.");
    } finally {
      setBusy(false);
    }
  };

  const savePastoral = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await savePrayerPastoralNoteFn({ data: { churchId, id: record.id, notes: pastoralNotes } });
      if (!result.ok) { setError(result.error); return; }
      setPastoralOpen(false);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the note.");
    } finally {
      setBusy(false);
    }
  };

  const moderate = async (approved: boolean) => {
    setBusy(true);
    setError("");
    try {
      const result = await setPrayerApprovalFn({ data: { churchId, id: record.id, approved } });
      if (!result.ok) { setError(result.error); return; }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change that request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={answered ? "border-emerald-300" : undefined}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {record.churchName ? (
            <span className="rounded-full border border-border bg-background px-2 py-0.5 font-medium text-muted-foreground">
              {record.churchName}
            </span>
          ) : null}
          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{categoryLabel(record.category)}</span>
          {isUrgent(record.urgency) ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">
              {record.urgency === "critical" ? "Crisis" : "Urgent"}
            </span>
          ) : null}
          {answered ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-900">Answered</span>
          ) : null}
          {!record.isApproved ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">Waiting for review</span>
          ) : null}
          {tier !== "public" ? (
            <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-muted-foreground">
              {prayerTierInfo.find((entry) => entry.id === tier)?.short}
            </span>
          ) : null}
          <span className="ml-auto text-muted-foreground">{timeAgo(record.createdAt)}</span>
        </div>
        <CardTitle className="mt-1.5 text-sm">{record.title}</CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Asked by {displayNameFor(record, tier)}
          {record.memberNo ? ` · ${record.memberNo}` : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="whitespace-pre-wrap text-xs text-muted-foreground">{record.description}</p>

        {answered && record.praiseReport ? (
          <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            <strong className="font-semibold">Praise report:</strong> {record.praiseReport}
          </div>
        ) : null}

        {tier === "pastoral" && record.pastoralNotes ? (
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
            <strong className="font-semibold">Pastoral note:</strong> {record.pastoralNotes}
            {record.assignedPastorName ? <p className="mt-1 text-muted-foreground">Follow-up: {record.assignedPastorName}</p> : null}
          </div>
        ) : null}

        {tier === "pastoral" && (record.requesterPhone || record.requesterEmail) ? (
          <p className="text-[11px] text-muted-foreground">
            {record.requesterPhone ? <a href={`tel:${record.requesterPhone.replace(/[^0-9+]/g, "")}`} className="hover:text-foreground">{record.requesterPhone}</a> : null}
            {record.requesterPhone && record.requesterEmail ? " · " : ""}
            {record.requesterEmail ? <a href={`mailto:${record.requesterEmail}`} className="hover:text-foreground">{record.requesterEmail}</a> : null}
          </p>
        ) : null}

        {note ? <p className="text-[11px] text-primary">{note}</p> : null}
        {error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <Button size="sm" variant={prayed ? "secondary" : "default"} disabled={busy || answered} onClick={() => void pray()}>
            <Flame className="h-3.5 w-3.5" />
            {prayed ? "You prayed" : "I prayed for this"} ({count})
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setVerseOpen(true)}>
            <BookOpen className="h-3.5 w-3.5" />
            Share verse
          </Button>
          {!answered ? (
            <Button size="sm" variant="ghost" onClick={() => setPraiseOpen(true)}>
              <Check className="h-3.5 w-3.5" />
              Mark answered
            </Button>
          ) : null}
          {tier === "pastoral" ? (
            <Button size="sm" variant="ghost" onClick={() => setPastoralOpen(true)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Pastoral note
            </Button>
          ) : null}
          {!record.isApproved ? (
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void moderate(true)}>Allow on wall</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void moderate(false)}>Keep hidden</Button>
            </span>
          ) : null}
        </div>
      </CardContent>

      <Dialog open={verseOpen} onOpenChange={setVerseOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Send a scripture</DialogTitle>
            <DialogDescription>Copy one to encourage the person who asked, or to pray it over them.</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {prayerPromises.map((entry) => (
              <button
                key={entry.reference}
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(`${entry.reference} — ${entry.text}`).catch(() => undefined);
                  setNote(`${entry.reference} copied.`);
                  setVerseOpen(false);
                }}
                className="w-full rounded-md border border-border p-2.5 text-left hover:bg-muted/60"
              >
                <span className="text-[11px] font-semibold">{entry.reference}</span>
                <span className="mt-1 block text-[11px] text-muted-foreground">{entry.text}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={praiseOpen} onOpenChange={setPraiseOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mark as answered</DialogTitle>
            <DialogDescription>The card turns green and the whole church can celebrate with them.</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1 text-xs">
            How did God answer?
            <Textarea rows={4} value={praise} onChange={(event) => setPraise(event.target.value)} maxLength={2000} />
          </label>
          {error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPraiseOpen(false)}>Cancel</Button>
            <Button disabled={busy || praise.trim().length < 3} onClick={() => void savePraise()}>
              {busy ? "Saving…" : "Save praise report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pastoralOpen} onOpenChange={setPastoralOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pastoral note</DialogTitle>
            <DialogDescription>Only the pastors wall shows this. It is kept with the request, not sent anywhere.</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1 text-xs">
            What the care team should know
            <Textarea rows={4} value={pastoralNotes} onChange={(event) => setPastoralNotes(event.target.value)} maxLength={2000} />
          </label>
          {error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPastoralOpen(false)}>Cancel</Button>
            <Button disabled={busy || pastoralNotes.trim().length < 3} onClick={() => void savePastoral()}>
              {busy ? "Saving…" : "Save note"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SubmitDialog({
  open,
  onClose,
  churchId,
  defaultTier,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  churchId: string | undefined;
  defaultTier: PrayerTier;
  onSaved: () => void;
}) {
  const [tier, setTier] = useState<PrayerTier>(defaultTier);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("general");
  const [anonymous, setAnonymous] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) setTier(defaultTier);
  }, [open, defaultTier]);

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await submitPrayerRequestFn({
        data: {
          churchId,
          title,
          description,
          category,
          confidentiality: tier,
          urgency: urgent ? "urgent" : "normal",
          isAnonymous: anonymous,
        },
      });
      if (!result.ok) { setError(result.error); return; }
      setTitle("");
      setDescription("");
      setAnonymous(false);
      setUrgent(false);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Submit a prayer request</DialogTitle>
          <DialogDescription>Choose who should carry this. It is never shown on a wider wall than the one you pick.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Where should this go?</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {prayerTierInfo.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTier(entry.id)}
                  className={`rounded-md border p-2.5 text-left text-[11px] ${
                    tier === entry.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60"
                  }`}
                >
                  <span className="block font-semibold">{entry.label}</span>
                  <span className="mt-0.5 block text-muted-foreground">{entry.hint}</span>
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">{tierPromise(tier)}</p>
          </div>

          <label className="block space-y-1 text-xs">
            Category
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {prayerCategories.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.label}</option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            Title
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Healing for my mother's surgery" maxLength={120} />
          </label>

          <label className="block space-y-1 text-xs">
            What should we pray for?
            <Textarea rows={5} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} />
          </label>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
              Keep my name anonymous on the wall
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} />
              Urgent — ask for a call or a visit
            </label>
          </div>

          {error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || title.trim().length < 4 || description.trim().length < 10} onClick={() => void send()}>
            {busy ? "Sending…" : "Submit prayer request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SheetDialog({
  open,
  busy,
  text,
  error,
  onClose,
}: {
  open: boolean;
  busy: boolean;
  text: string;
  error: string;
  onClose: () => void;
}) {
  /** Print the sheet in a clean window, with the text set as text so nothing is escaped into HTML. */
  const print = () => {
    const win = window.open("", "_blank");
    if (!win) return;
    const pre = win.document.createElement("pre");
    pre.style.font = "12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace";
    pre.style.padding = "24px";
    pre.textContent = text;
    win.document.body.style.margin = "0";
    win.document.body.appendChild(pre);
    win.focus();
    win.print();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Weekly prayer sheet</DialogTitle>
          <DialogDescription>
            For the intercessory meeting. It leaves out the pastors&apos; vault and every phone number, because this sheet is
            printed and carried into a room.
          </DialogDescription>
        </DialogHeader>
        {busy ? (
          <p className="py-6 text-xs text-muted-foreground">Building the sheet…</p>
        ) : error ? (
          <p role="alert" className="py-4 text-xs text-destructive">{error}</p>
        ) : (
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-[11px]">{text}</pre>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={!text}
            onClick={() => void navigator.clipboard?.writeText(text).catch(() => undefined)}
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            Copy
          </Button>
          <Button disabled={!text} onClick={print}>
            <Printer className="h-3.5 w-3.5" />
            Print
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
