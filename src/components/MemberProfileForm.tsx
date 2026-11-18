import { useState } from "react";
import { Save, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ministryDirectory } from "@/lib/ministry-directory";
import { memberStatuses, normalizeMinistry, type MemberRecord, type MemberStatus } from "@/lib/member-directory";

type Draft = Omit<MemberRecord, "memberNo">;
const tabClass = "shrink-0 rounded-none border-b-2 border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none";

export function MemberProfileForm({ initial, previewNo, onSave, onCancel }: { initial?: MemberRecord | undefined; previewNo: string; onSave: (data: Draft) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>({ firstName: "", lastName: "", phone: "", email: "", ministry: null, status: "Active", ...initial });
  const [tab, setTab] = useState("overview");
  const [error, setError] = useState("");
  const field = (key: keyof Draft, label: string, type = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={`member-${key}`} className="text-xs">{label}</Label>
      <Input id={`member-${key}`} type={type} value={draft[key] ?? ""} onChange={e => setDraft(p => ({ ...p, [key]: e.target.value }))} className="h-9 text-sm" />
    </div>
  );
  const notes = (key: "familyNotes" | "pastoralNotes", label: string) => (
    <div className="space-y-1.5"><Label htmlFor={`member-${key}`} className="text-xs">{label}</Label><Textarea id={`member-${key}`} value={draft[key] ?? ""} onChange={e => setDraft(p => ({ ...p, [key]: e.target.value }))} className="min-h-32 text-sm" /></div>
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.firstName.trim() || !draft.lastName.trim()) { setTab("overview"); setError("First and last name are required."); return; }
    if (draft.email && !/^\S+@\S+\.\S+$/.test(draft.email)) { setTab("overview"); setError("Enter a valid email."); return; }
    onSave({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), ministry: normalizeMinistry(draft.ministry) });
  };
  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <DialogHeader className="border-b px-5 py-4 text-left">
        <div className="flex items-center gap-3 pr-7">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-primary">{initial ? `${initial.firstName[0]}${initial.lastName[0]}` : <UserRound className="h-5 w-5" />}</div>
          <div className="min-w-0"><DialogTitle className="text-base">{initial ? "Edit Member Profile" : "Add Member"}</DialogTitle><p className="mt-1 break-all font-mono text-xs text-muted-foreground">{initial?.memberNo ?? previewNo}</p></div>
        </div>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto px-5 pb-5">
        <Tabs value={tab} onValueChange={setTab}>
          <div className="overflow-x-auto"><TabsList className="h-auto w-max min-w-full justify-start gap-1 rounded-none border-b bg-transparent p-0">
            <TabsTrigger value="overview" className={tabClass}>Overview</TabsTrigger><TabsTrigger value="family" className={tabClass}>Family</TabsTrigger><TabsTrigger value="milestones" className={tabClass}>Spiritual Milestones</TabsTrigger><TabsTrigger value="pastoral" className={tabClass}>Pastoral Notes</TabsTrigger>
          </TabsList></div>
          <TabsContent value="overview" className="mt-5 space-y-6">
            <section className="space-y-3"><h3 className="text-sm font-semibold">Personal information</h3><div className="grid gap-3 sm:grid-cols-2">{field("firstName", "First name *")}{field("lastName", "Last name *")}{field("birthday", "Birthday", "date")}{field("civilStatus", "Civil status")}</div></section>
            <section className="space-y-3"><h3 className="text-sm font-semibold">Contact information</h3><div className="grid gap-3 sm:grid-cols-2">{field("phone", "Phone", "tel")}{field("email", "Email", "email")}<div className="sm:col-span-2">{field("homeAddress", "Home address")}</div>{field("socialMedia", "Social media link")}</div></section>
            <section className="space-y-3"><h3 className="text-sm font-semibold">Church record</h3><div className="grid gap-3 sm:grid-cols-2">
              {field("title", "Title / Position (e.g. Ptr., Elder, Deacon)")}
              {field("servingTitle", "Serving title (role in ministry)")}
              <div className="space-y-1.5"><Label htmlFor="member-ministry" className="text-xs">Ministry</Label><Select value={normalizeMinistry(draft.ministry) ?? "none"} onValueChange={v => setDraft(p => ({ ...p, ministry: v === "none" ? null : v }))}><SelectTrigger id="member-ministry" className="w-full"><SelectValue placeholder="None" /></SelectTrigger><SelectContent><SelectItem value="none">None</SelectItem>{ministryDirectory.map(m => <SelectItem key={m.id} value={m.name}>{m.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label htmlFor="member-status" className="text-xs">Status</Label><Select value={draft.status} onValueChange={v => setDraft(p => ({ ...p, status: v as MemberStatus }))}><SelectTrigger id="member-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{memberStatuses.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
            </div></section>
            <section className="space-y-3"><h3 className="text-sm font-semibold">Emergency contact</h3><div className="grid gap-3 sm:grid-cols-2">{field("emergencyContact", "Contact person")}{field("emergencyPhone", "Emergency phone", "tel")}</div></section>
          </TabsContent>
          <TabsContent value="family" className="mt-5 space-y-4"><h3 className="text-sm font-semibold">Family & household</h3>{field("household", "Household name")}{notes("familyNotes", "Family / household details")}</TabsContent>
          <TabsContent value="milestones" className="mt-5 space-y-4"><h3 className="text-sm font-semibold">Spiritual milestones</h3><div className="grid gap-4 sm:grid-cols-2">{field("firstVisit", "First visit", "date")}{field("salvation", "Salvation", "date")}{field("waterBaptism", "Water baptism", "date")}{field("membershipClass", "Membership class", "date")}</div></TabsContent>
          <TabsContent value="pastoral" className="mt-5 space-y-4"><h3 className="text-sm font-semibold">Pastoral care</h3>{notes("pastoralNotes", "Pastoral notes")}</TabsContent>
        </Tabs>
      </div>
      <div className="border-t bg-muted/30 px-5 py-3">{error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button><Button type="submit" size="sm"><Save className="h-4 w-4" />{initial ? "Save changes" : "Add Member"}</Button></div></div>
    </form>
  );
}