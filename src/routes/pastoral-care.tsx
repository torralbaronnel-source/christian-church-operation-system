import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { HeartHandshake, Lock, Plus } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useActiveChurch } from "@/lib/active-church";
import { listPastoralNotesFn, savePastoralNoteFn } from "@/features/pastoral-care/pastoral.functions";
import type { PastoralNote } from "@/features/pastoral-care/pastoral.server";

export const Route = createFileRoute("/pastoral-care")({
  head: () => ({
    meta: [
      { title: "Pastoral Care — Church OS" },
      { name: "description", content: "Confidential care notes and follow-ups." },
      { property: "og:title", content: "Pastoral Care — Church OS" },
      { property: "og:description", content: "Confidential care notes and follow-ups." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const active = useActiveChurch();
  const [notes, setNotes] = useState<PastoralNote[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [memberId, setMemberId] = useState("");
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    listPastoralNotesFn({ data: { churchId: active.churchId ?? undefined } })
      .then((result) => {
        if (!live) return;
        if (!result.ok) { setError(result.error); setNotes([]); }
        else { setError(""); setNotes(result.data); }
      })
      .catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : "Could not load the care log."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [active.churchId]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await savePastoralNoteFn({
        data: {
          memberId: memberId.trim(),
          notes: text,
          churchId: active.churchId ?? undefined,
          ...(author.trim() ? { author: author.trim() } : {}),
        },
      });
      if (!result.ok) { setError(result.error); return; }
      setNotes((prev) => [result.data, ...prev.filter((note) => note.memberId !== result.data.memberId)]);
      setMemberId("");
      setText("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the note.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Pastoral Care" subtitle="Confidential care notes. Only roles with confidential access can read this screen." />

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span><strong className="font-semibold">Access check:</strong> {error}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-3">
          {loading ? (
            <p className="py-6 text-xs text-muted-foreground">Loading the care log…</p>
          ) : notes.length === 0 ? (
            <EmptyModule icon={HeartHandshake} title="No care notes yet" text="Record a pastoral note from the panel beside this list." />
          ) : (
            notes.map((note) => (
              <Card key={note.memberId}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{note.fullName}</CardTitle>
                  <p className="text-[11px] text-muted-foreground">{note.memberNo} · updated {note.updatedAt}</p>
                </CardHeader>
                <CardContent>
                  <p className="whitespace-pre-wrap text-xs text-muted-foreground">{note.notes}</p>
                </CardContent>
              </Card>
            ))
          )}
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-sm">Record a care note</CardTitle>
            <p className="text-[11px] text-muted-foreground">Notes are timestamped and never deleted.</p>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-3">
              <label className="block space-y-1 text-xs">
                Member id
                <Input value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder="mem_…" required />
              </label>
              <label className="block space-y-1 text-xs">
                Counseled by
                <Input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Ptr. Juan Dela Cruz" />
              </label>
              <label className="block space-y-1 text-xs">
                Note
                <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} required minLength={3} maxLength={2000} />
              </label>
              {error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
              <Button type="submit" size="sm" disabled={busy || !memberId.trim() || text.trim().length < 3}>
                <Plus className="h-3.5 w-3.5" />
                {busy ? "Saving…" : "Save note"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
