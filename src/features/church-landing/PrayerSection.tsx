import { useEffect, useState } from "react";
import { Check, Flame, HandHeart, Loader2, Send } from "lucide-react";
import { guestPrivacyNotice } from "@/features/privacy/privacy-directory";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  categoryLabel,
  prayerCategories,
  prayerTierInfo,
  tierPromise,
  type PrayerRecord,
  type PrayerTier,
} from "@/features/prayer/prayer-directory";
import { publicPrayFn, publicPrayerWallFn, publicSubmitPrayerFn } from "@/features/prayer/prayer.functions";

/**
 * The prayer doorway on a church's own website.
 *
 * A neighbour, a seeker, or a member on their phone can send a need without an
 * account — and choose who carries it. Nothing here shows a name the sender
 * asked to hide, and nothing here can reach the other two walls: the address is
 * the only identity the browser supplies, and the server decides the rest.
 */
export function PrayerSection({ slug, churchName }: { slug: string; churchName?: string }) {
  const [formOpen, setFormOpen] = useState(false);
  const [wallOpen, setWallOpen] = useState(false);

  return (
    <section className="border-t border-border bg-card">
      <div className="mx-auto max-w-5xl px-6 py-14">
        <div className="max-w-2xl">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <HandHeart className="h-3.5 w-3.5 text-primary" /> Prayer
          </p>
          <h2 className="mt-3 text-2xl font-semibold leading-tight">Need prayer? We believe God hears.</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Our pastors and intercessory team pray over every single need submitted. Send yours with no account
            needed, and choose how privately you want it carried.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button className="h-10" onClick={() => setFormOpen(true)}>
              <Send className="mr-2 h-4 w-4" /> Submit a prayer need
            </Button>
            <Button variant="outline" className="h-10" onClick={() => setWallOpen(true)}>
              <Flame className="mr-2 h-4 w-4" /> View the prayer wall
            </Button>
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">
            Your name is shown only if you allow it. A need marked for the pastors is never shown publicly.
          </p>
        </div>
      </div>

      <SubmitNeedDialog
        open={formOpen}
        slug={slug}
        churchName={churchName}
        onClose={() => setFormOpen(false)}
      />
      <PublicWallDialog open={wallOpen} slug={slug} onClose={() => setWallOpen(false)} />
    </section>
  );
}

function SubmitNeedDialog({
  open,
  slug,
  churchName,
  onClose,
}: {
  open: boolean;
  slug: string;
  churchName?: string | undefined;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [tier, setTier] = useState<PrayerTier>("public");
  const [category, setCategory] = useState("general");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [urgent, setUrgent] = useState(false);
  // The honeypot. It is hidden from people and filled in by bots.
  const [website, setWebsite] = useState("");
  // A public form has no account to attach a consent record to, so the box is a
  // plain acknowledgement: the notice is shown, the tick is required, and the
  // send button waits for it.
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ quarantined: boolean; note?: string | undefined } | null>(null);

  const reset = () => {
    setTitle("");
    setDescription("");
    setUrgent(false);
    setSent(null);
    setConsented(false);
    setError("");
  };

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await publicSubmitPrayerFn({
        data: {
          slug,
          requesterName: name,
          requesterEmail: email,
          requesterPhone: phone,
          title,
          description,
          category,
          confidentiality: tier,
          urgency: urgent ? "urgent" : "normal",
          isAnonymous: anonymous,
          website,
        },
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSent({ quarantined: result.data.quarantined, note: result.data.note });
      setName("");
      setEmail("");
      setPhone("");
      setTitle("");
      setDescription("");
      setAnonymous(false);
      setUrgent(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the prayer request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
          reset();
        }
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        {sent ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Check className="h-4 w-4 text-emerald-600" /> Your prayer need was received
              </DialogTitle>
              <DialogDescription>
                {sent.quarantined
                  ? sent.note || "A staff member will read it before it appears on the wall."
                  : "It is with the people you chose. Thank you for letting us pray with you."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => { onClose(); reset(); }}>Close</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Submit a prayer need</DialogTitle>
              <DialogDescription>Choose who should carry this. It is never shown more widely than you pick.</DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Who should pray for this?</p>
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

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  Your name
                  <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Juan dela Cruz" maxLength={120} />
                </label>
                <label className="block space-y-1 text-xs">
                  Mobile number (optional)
                  <Input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0917 123 4567" maxLength={30} />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                Email (optional, so we can follow up)
                <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
              </label>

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
                  Urgent — please call or visit
                </label>
              </div>

              {/* Hidden from people, filled in by bots. */}
              <input
                type="text"
                name="website"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                className="hidden"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
              />

              <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                <p>{guestPrivacyNotice(churchName ?? "this church")}</p>
                <label className="flex items-start gap-2 text-foreground">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={consented}
                    onChange={(event) => setConsented(event.target.checked)}
                  />
                  <span>
                    I have read this and agree to my details being used this way. See the{" "}
                    <a href="/privacy" target="_blank" rel="noreferrer" className="underline">
                      privacy notice
                    </a>
                    .
                  </span>
                </label>
              </div>

              {error ? <p role="alert" className="text-[11px] text-destructive">{error}</p> : null}
            </div>

            <DialogFooter>
              <Button variant="ghost" onClick={() => { onClose(); reset(); }}>Cancel</Button>
              <Button
                disabled={busy || !consented || name.trim().length < 2 || title.trim().length < 4 || description.trim().length < 10}
                onClick={() => void send()}
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {busy ? "Sending…" : "Send my prayer need"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PublicWallDialog({ open, slug, onClose }: { open: boolean; slug: string; onClose: () => void }) {
  const [rows, setRows] = useState<PrayerRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prayed, setPrayed] = useState<Record<string, number>>({});

  // Loaded when the dialog opens, so the church's own page stays light.
  useEffect(() => {
    if (!open) return;
    let live = true;
    setBusy(true);
    publicPrayerWallFn({ data: { slug } })
      .then((result) => {
        if (!live) return;
        if (result.ok) setRows(result.data);
        else setError(result.error);
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : "Could not load the prayer wall.");
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [open, slug]);

  const pray = async (id: string) => {
    try {
      const result = await publicPrayFn({ data: { slug, id } });
      if (result.ok) setPrayed((prev) => ({ ...prev, [id]: result.data.prayerCount }));
      else setError(result.error);
    } catch {
      setError("Could not record that you prayed.");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
          setRows([]);
          setPrayed({});
          setError("");
        }
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Prayer wall</DialogTitle>
          <DialogDescription>Needs the church family has shared openly. Tap to stand with someone.</DialogDescription>
        </DialogHeader>
        {busy ? (
          <p className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading the wall…
          </p>
        ) : error ? (
          <p role="alert" className="py-4 text-xs text-destructive">{error}</p>
        ) : rows.length === 0 ? (
          <p className="py-6 text-xs text-muted-foreground">Nothing has been shared on the wall yet. You could be the first.</p>
        ) : (
          <div className="space-y-2.5">
            {rows.map((row) => {
              const count = prayed[row.id] ?? row.prayerCount;
              return (
                <Card key={row.id}>
                  <CardContent className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{categoryLabel(row.category)}</span>
                      {row.status === "answered" ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-900">Answered</span>
                      ) : null}
                    </div>
                    <p className="text-sm font-medium">{row.title}</p>
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">{row.description}</p>
                    <p className="text-[11px] text-muted-foreground">Asked by {row.requesterName}</p>
                    <Button size="sm" variant="outline" onClick={() => void pray(row.id)} disabled={row.status === "answered"}>
                      <Flame className="h-3.5 w-3.5" /> I prayed ({count})
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
