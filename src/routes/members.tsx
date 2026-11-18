import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { CalendarDays, Download, Eye, HeartHandshake, Home, Mail, Pencil, Phone, Plus, Printer, QrCode, Search, Trash2, Users } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ministryDirectory } from "@/lib/ministry-directory";
import { formatMemberNo, memberStatuses, sampleMembers, type MemberRecord, type MemberStatus } from "@/lib/member-directory";

export const Route = createFileRoute("/members")({
  head: () => ({
    meta: [
      { title: "List of Membership — Church OS" },
      { name: "description", content: "Member directory with permanent member numbers and downloadable QR IDs." },
      { property: "og:title", content: "List of Membership — Church OS" },
      { property: "og:description", content: "Member directory with permanent member numbers and downloadable QR IDs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const statusTone: Record<MemberStatus, string> = {
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  "New Convert": "bg-accent text-primary border-border",
  Visitor: "bg-amber-50 text-amber-700 border-amber-200",
  Inactive: "bg-muted text-muted-foreground border-border",
};

type Mode = { kind: "add" } | { kind: "edit"; m: MemberRecord } | { kind: "view"; m: MemberRecord } | { kind: "qr"; m: MemberRecord } | { kind: "remove"; m: MemberRecord } | null;

function Page() {
  const [members, setMembers] = useState<MemberRecord[]>(sampleMembers);
  const [nextSeq, setNextSeq] = useState(sampleMembers.length + 1);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>(null);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return members;
    return members.filter((m) => `${m.memberNo} ${m.firstName} ${m.lastName} ${m.email} ${m.ministry}`.toLowerCase().includes(s));
  }, [members, q]);

  const save = (data: Omit<MemberRecord, "memberNo">) => {
    if (mode?.kind === "edit") setMembers((p) => p.map((x) => (x.memberNo === mode.m.memberNo ? { ...x, ...data } : x)));
    else { setMembers((p) => [{ ...data, memberNo: formatMemberNo(nextSeq) }, ...p]); setNextSeq((n) => n + 1); }
    setMode(null);
  };

  return (
    <>
      <PageHeader title="List of Membership" subtitle="Every member gets a permanent number and QR ID.">
        <Button size="sm" onClick={() => setMode({ kind: "add" })}><Plus className="h-4 w-4" /> Add Member</Button>
      </PageHeader>

      <div className="rounded-lg border bg-card">
        <div className="flex items-center gap-2 border-b p-3">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, number, ministry…" className="h-8 pl-8 text-xs" />
          </div>
          <span className="ml-auto text-xs text-muted-foreground">{rows.length} of {members.length} members</span>
        </div>

        {members.length === 0 ? (
          <EmptyModule icon={Users} title="No members yet" text="Click Add Member to create the first record." />
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-xs text-muted-foreground">No members match “{q}”.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Member No.</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Contact</th>
                  <th className="px-3 py-2 font-medium">Ministry</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.memberNo} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs text-primary">{m.memberNo}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-primary">{m.firstName[0]}{m.lastName[0]}</div>
                        <span className="font-medium">{m.firstName} {m.lastName}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground"><div>{m.phone}</div><div>{m.email}</div></td>
                    <td className="px-3 py-2 text-xs">{m.ministry}</td>
                    <td className="px-3 py-2"><Badge variant="outline" className={`text-[11px] ${statusTone[m.status]}`}>{m.status}</Badge></td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-0.5">
                        <IconBtn label="View" onClick={() => setMode({ kind: "view", m })}><Eye className="h-4 w-4" /></IconBtn>
                        <IconBtn label="QR ID" onClick={() => setMode({ kind: "qr", m })}><QrCode className="h-4 w-4" /></IconBtn>
                        <IconBtn label="Edit" onClick={() => setMode({ kind: "edit", m })}><Pencil className="h-4 w-4" /></IconBtn>
                        <IconBtn label="Remove" danger onClick={() => setMode({ kind: "remove", m })}><Trash2 className="h-4 w-4" /></IconBtn>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={mode?.kind === "add" || mode?.kind === "edit"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{mode?.kind === "edit" ? "Edit Member" : "Add Member"}</DialogTitle></DialogHeader>
          {(mode?.kind === "add" || mode?.kind === "edit") && (
            <MemberForm key={mode.kind === "edit" ? mode.m.memberNo : "new"} initial={mode.kind === "edit" ? mode.m : undefined} previewNo={formatMemberNo(nextSeq)} onCancel={() => setMode(null)} onSave={save} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={mode?.kind === "view"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto p-0">
          {mode?.kind === "view" && <MemberProfile m={mode.m} onQr={() => setMode({ kind: "qr", m: mode.m })} />}
        </DialogContent>
      </Dialog>

      <Dialog open={mode?.kind === "qr"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Member QR ID</DialogTitle></DialogHeader>
          {mode?.kind === "qr" && <QrCard m={mode.m} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={mode?.kind === "remove"} onOpenChange={(o) => !o && setMode(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this member?</AlertDialogTitle>
            <AlertDialogDescription>
              {mode?.kind === "remove" && `${mode.m.firstName} ${mode.m.lastName} (${mode.m.memberNo}) will be removed from the list. Their permanent number will not be reused.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (mode?.kind === "remove") setMembers((p) => p.filter((x) => x.memberNo !== mode.m.memberNo)); setMode(null); }}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={onClick} className={`h-7 w-7 ${danger ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive" : "text-muted-foreground hover:text-primary"}`}>
      {children}
    </Button>
  );
}

function MemberForm({ initial, previewNo, onSave, onCancel }: { initial?: MemberRecord | undefined; previewNo: string; onSave: (d: Omit<MemberRecord, "memberNo">) => void; onCancel: () => void }) {
  const [f, setF] = useState({ firstName: initial?.firstName ?? "", lastName: initial?.lastName ?? "", phone: initial?.phone ?? "", email: initial?.email ?? "", ministry: initial?.ministry ?? "Unassigned", status: initial?.status ?? ("Active" as MemberStatus) });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.firstName.trim() || !f.lastName.trim()) return setErr("First and last name are required.");
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) return setErr("Enter a valid email.");
    onSave({ ...f, firstName: f.firstName.trim(), lastName: f.lastName.trim() });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-xs text-muted-foreground">Permanent No.: <span className="font-mono text-primary">{initial?.memberNo ?? previewNo}</span></p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name *"><Input value={f.firstName} onChange={set("firstName")} /></Field>
        <Field label="Last name *"><Input value={f.lastName} onChange={set("lastName")} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Email"><Input value={f.email} onChange={set("email")} /></Field>
        <Field label="Ministry">
          <Select value={f.ministry} onValueChange={(v) => setF({ ...f, ministry: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Unassigned">Unassigned</SelectItem>
              {ministryDirectory.map((m) => <SelectItem key={m.id} value={m.name}>{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Status">
          <Select value={f.status} onValueChange={(v) => setF({ ...f, status: v as MemberStatus })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{memberStatuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm">{initial ? "Save changes" : "Add Member"}</Button>
      </DialogFooter>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1"><Label className="text-xs">{label}</Label>{children}</div>;
}

function MemberProfile({ m, onQr }: { m: MemberRecord; onQr: () => void }) {
  const milestones = ["First visit", "Salvation", "Water baptism", "Membership class"];

  return (
    <>
      <DialogHeader className="border-b px-5 py-4 text-left">
        <div className="flex flex-wrap items-center gap-3 pr-7">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-primary">
            {m.firstName[0]}{m.lastName[0]}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="text-base">{m.firstName} {m.lastName}</DialogTitle>
              <Badge variant="outline" className={`text-[11px] ${statusTone[m.status]}`}>{m.status}</Badge>
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">{m.memberNo}</p>
          </div>
          <Button size="sm" variant="outline" onClick={onQr}><QrCode className="h-4 w-4" /> QR ID</Button>
        </div>
      </DialogHeader>

      <Tabs defaultValue="overview" className="px-5 pb-5">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b bg-transparent p-0">
          <TabsTrigger value="overview" className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Overview</TabsTrigger>
          <TabsTrigger value="family" className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Family</TabsTrigger>
          <TabsTrigger value="milestones" className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Spiritual Milestones</TabsTrigger>
          <TabsTrigger value="pastoral" className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">Pastoral Notes</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-5">
          <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
            <ProfileSection title="Contact information">
              <ProfileField icon={Phone} label="Phone" value={m.phone} />
              <ProfileField icon={Mail} label="Email" value={m.email} />
              <ProfileField icon={Home} label="Home address" value="Not recorded" />
              <ProfileField icon={CalendarDays} label="Birthday" value="Not recorded" />
            </ProfileSection>
            <ProfileSection title="Church record">
              <ProfileField label="Member number" value={m.memberNo} mono />
              <ProfileField label="Status" value={m.status} />
              <ProfileField label="Ministry" value={m.ministry} />
              <ProfileField label="First visit" value="Not recorded" />
            </ProfileSection>
            <ProfileSection title="Emergency contact">
              <ProfileField label="Contact person" value="Not recorded" />
              <ProfileField label="Phone" value="Not recorded" />
            </ProfileSection>
            <ProfileSection title="Attendance">
              <p className="text-xs text-muted-foreground">No attendance history recorded.</p>
            </ProfileSection>
          </div>
        </TabsContent>

        <TabsContent value="family" className="mt-5">
          <ProfileSection title="Family & household">
            <div className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-8 text-center">
              <Users className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm font-medium">No family members linked</p>
              <p className="text-xs text-muted-foreground">Household relationships have not been recorded.</p>
            </div>
          </ProfileSection>
        </TabsContent>

        <TabsContent value="milestones" className="mt-5">
          <ProfileSection title="Spiritual milestones">
            <div className="divide-y">
              {milestones.map((milestone) => (
                <div key={milestone} className="flex items-center justify-between gap-4 py-3 first:pt-0">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground"><CalendarDays className="h-4 w-4" /></span>
                    <span className="text-sm font-medium">{milestone}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">Not recorded</span>
                </div>
              ))}
            </div>
          </ProfileSection>
        </TabsContent>

        <TabsContent value="pastoral" className="mt-5">
          <ProfileSection title="Pastoral care notes">
            <div className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-8 text-center">
              <HeartHandshake className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm font-medium">No pastoral notes on file</p>
            </div>
          </ProfileSection>
        </TabsContent>
      </Tabs>
    </>
  );
}

function ProfileSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function ProfileField({ icon: Icon, label, value, mono = false }: { icon?: typeof Phone; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start gap-2.5 border-b py-2.5 last:border-b-0">
      {Icon && <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      <dt className="w-28 shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 break-words text-xs font-medium ${mono ? "font-mono" : ""}`}>{value || "Not recorded"}</dd>
    </div>
  );
}

/** Renders a card image (QR + name below + number) for PNG download/print. */
function buildCard(qr: HTMLCanvasElement, m: MemberRecord) {
  const c = document.createElement("canvas");
  c.width = 600; c.height = 760;
  const g = c.getContext("2d")!;
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#172B4D"; g.fillRect(0, 0, c.width, 70);
  g.fillStyle = "#FFFFFF"; g.font = "600 22px Inter, sans-serif"; g.textAlign = "center";
  g.fillText("OFFICIAL MEMBERSHIP ID", 300, 44);
  g.drawImage(qr, 100, 110, 400, 400);
  g.fillStyle = "#202938"; g.font = "700 34px Inter, sans-serif";
  g.fillText(`${m.firstName} ${m.lastName}`.toUpperCase(), 300, 580);
  g.fillStyle = "#315EAB"; g.font = "600 26px monospace";
  g.fillText(m.memberNo, 300, 630);
  g.fillStyle = "#737D8C"; g.font = "20px Inter, sans-serif";
  g.fillText(m.ministry, 300, 670);
  return c.toDataURL("image/png");
}

function QrCard({ m }: { m: MemberRecord }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const download = () => {
    if (!ref.current) return;
    const a = document.createElement("a");
    a.href = buildCard(ref.current, m);
    a.download = `${m.memberNo}-${m.lastName}.png`;
    a.click();
  };
  const print = () => {
    if (!ref.current) return;
    const w = window.open("");
    if (!w) return;
    w.document.write(`<img src="${buildCard(ref.current, m)}" style="width:300px" onload="window.print()" />`);
  };
  return (
    <div className="space-y-4">
      <div className="mx-auto w-60 overflow-hidden rounded-lg border">
        <div className="bg-primary py-2 text-center text-[11px] font-semibold tracking-wide text-primary-foreground">OFFICIAL MEMBERSHIP ID</div>
        <div className="flex flex-col items-center gap-2 p-4">
          <QRCodeCanvas ref={ref} value={m.memberNo} size={400} marginSize={1} style={{ width: 176, height: 176 }} />
          <p className="text-center text-sm font-bold uppercase">{m.firstName} {m.lastName}</p>
          <p className="font-mono text-xs text-primary">{m.memberNo}</p>
          <p className="text-[11px] text-muted-foreground">{m.ministry}</p>
        </div>
      </div>
      <div className="flex justify-center gap-2">
        <Button size="sm" onClick={download}><Download className="h-4 w-4" /> Download PNG</Button>
        <Button size="sm" variant="outline" onClick={print}><Printer className="h-4 w-4" /> Print</Button>
      </div>
    </div>
  );
}
