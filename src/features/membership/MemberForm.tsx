import { useState, type ReactNode } from "react";
import { Save, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Choice, Field, Notice } from "@/features/events/events-ui";
import { ministryDirectory } from "@/lib/ministry-directory";
import {
  canEditMember,
  canEditNotesOnly,
  canViewPastoralNotes,
  civilStatuses,
  emptyMemberDraft,
  familyRoles,
  fullName,
  memberStatusLabels,
  memberStatuses,
  normalizeMinistry,
  validateMemberDraft,
  type DraftErrors,
  type MemberDraft,
  type MemberStatus,
} from "./membership-directory";

const tabs = ["overview", "family", "journey", "pastoral"] as const;
type Tab = (typeof tabs)[number];

const tabLabels: Record<Tab, string> = {
  overview: "Overview",
  family: "Family",
  journey: "Spiritual Journey",
  pastoral: "Pastoral",
};

/**
 * The one member form, shared by Add and Edit. It validates on submit with the
 * same pure rules the server uses, so the message a person sees is the message
 * the server would have given.
 */
export function MemberForm({
  initial,
  previewNo,
  roleSlug,
  onSubmit,
  onCancel,
  busy,
  error,
}: {
  initial?: { record: MemberDraft; memberNo: string } | undefined;
  previewNo: string;
  roleSlug: string;
  onSubmit: (draft: MemberDraft) => void;
  onCancel: () => void;
  busy: boolean;
  error?: string | undefined;
}) {
  const [draft, setDraft] = useState<MemberDraft>(initial ? initial.record : emptyMemberDraft);
  const [tab, setTab] = useState<Tab>("overview");
  const [errors, setErrors] = useState<DraftErrors>({});

  // A deacon may only touch the pastoral log; everyone else gets the full form.
  const notesOnly = !canEditMember(roleSlug) && canEditNotesOnly(roleSlug);
  const mayReadNotes = canViewPastoralNotes(roleSlug);

  const set = <K extends keyof MemberDraft>(key: K, value: MemberDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const text = (key: keyof MemberDraft, label: string, type = "text", placeholder?: string) => (
    <Field key={key} label={label} id={`member-${key}`} error={errors[key]}>
      <Input
        id={`member-${key}`}
        type={type}
        value={String(draft[key] ?? "")}
        placeholder={placeholder}
        onChange={(event) => set(key, event.target.value as MemberDraft[typeof key])}
        className="h-8 text-xs"
      />
    </Field>
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (notesOnly) {
      onSubmit({ ...draft, pastoralNotes: draft.pastoralNotes ?? "" });
      return;
    }
    const found = validateMemberDraft(draft);
    setErrors(found);
    if (Object.keys(found).length) {
      // Land on the tab that holds the first offending field.
      const keys = Object.keys(found);
      if (keys.some((key) => ["firstVisitDate", "salvationDate", "waterBaptismDate", "membershipClassDate"].includes(key))) setTab("journey");
      else if (keys.some((key) => ["householdName", "familyRole", "familyNotes"].includes(key))) setTab("family");
      else setTab("overview");
      return;
    }
    onSubmit({ ...draft, ministry: normalizeMinistry(draft.ministry) });
  };

  const showTab = (value: Tab) =>
    notesOnly ? value === "pastoral" : value === "pastoral" ? mayReadNotes : true;

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <DialogHeader className="border-b border-border px-4 py-3 text-left">
        <div className="flex items-center gap-3 pr-7">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-primary">
            {initial ? fullName(initial.record as never).slice(0, 2).toUpperCase() : <UserRound className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <DialogTitle className="text-sm">{initial ? "Edit member record" : "Add member"}</DialogTitle>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {initial?.memberNo ?? previewNo}
            </p>
          </div>
        </div>
      </DialogHeader>

      <div className="min-h-0 overflow-y-auto px-4 py-3">
        {notesOnly && (
          <div className="mb-3">
            <Notice tone="blue">
              Your role can update the pastoral care notes only. Ask a Church Admin to change other fields.
            </Notice>
          </div>
        )}

        <div className="mb-3 flex gap-1 overflow-x-auto border-b border-border">
          {tabs.filter(showTab).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`shrink-0 border-b-2 px-3 py-1.5 text-[11px] font-medium ${
                tab === value
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tabLabels[value]}
            </button>
          ))}
        </div>

        {error && <div className="mb-3"><Notice>{error}</Notice></div>}

        {(tab === "overview" || notesOnly) && !notesOnly && (
          <div className="space-y-4">
            <FormSection title="Name and identity">
              <div className="grid gap-3 sm:grid-cols-2">
                {text("title", "Title (Ptr., Elder, Deacon, Bro., Sis.)")}
                {text("firstName", "First name *")}
                {text("lastName", "Last name *")}
                <Field label="Status" id="member-status" error={errors.status}>
                  <Choice
                    id="member-status"
                    value={draft.status}
                    onChange={(value) => set("status", value as MemberStatus)}
                    options={memberStatuses.map((status) => ({ value: status, label: memberStatusLabels[status] }))}
                  />
                </Field>
              </div>
            </FormSection>

            <FormSection title="Contact">
              <div className="grid gap-3 sm:grid-cols-2">
                {text("phone", "Phone", "tel")}
                {text("email", "Email", "email")}
                {text("socialMedia", "Social media link", "url", "https://facebook.com/…")}
                {text("homeAddress", "Home address")}
              </div>
            </FormSection>

            <FormSection title="Demographics and emergency contact">
              <div className="grid gap-3 sm:grid-cols-2">
                {text("birthday", "Birthday", "date")}
                <Field label="Civil status" id="member-civil" error={errors.civilStatus}>
                  <Choice
                    id="member-civil"
                    value={draft.civilStatus ?? "Single"}
                    onChange={(value) => set("civilStatus", value)}
                    options={civilStatuses.map((status) => ({ value: status, label: status }))}
                  />
                </Field>
                {text("emergencyContact", "Emergency contact person")}
                {text("emergencyPhone", "Emergency phone", "tel")}
              </div>
            </FormSection>

            <FormSection title="Serving">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ministry" id="member-ministry" hint="Leave on None to keep it blank.">
                  <Choice
                    id="member-ministry"
                    value={normalizeMinistry(draft.ministry) ?? "none"}
                    onChange={(value) => set("ministry", value === "none" ? null : value)}
                    options={[{ value: "none", label: "None" }, ...ministryDirectory.map((ministry) => ({ value: ministry.name, label: ministry.name }))]}
                  />
                </Field>
                {text("servingTitle", "Serving title (Lead Vocalist, Head Usher…)")}
              </div>
            </FormSection>
          </div>
        )}

        {tab === "family" && !notesOnly && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {text("householdName", "Household name")}
              <Field label="Role in the household" id="member-family-role">
                <Choice
                  id="member-family-role"
                  value={draft.familyRole ?? "Head"}
                  onChange={(value) => set("familyRole", value)}
                  options={familyRoles.map((role) => ({ value: role, label: role }))}
                />
              </Field>
            </div>
            <Field label="Family / household details" id="member-family-notes">
              <Textarea
                id="member-family-notes"
                value={draft.familyNotes ?? ""}
                onChange={(event) => set("familyNotes", event.target.value)}
                className="min-h-24 text-xs"
              />
            </Field>
          </div>
        )}

        {tab === "journey" && !notesOnly && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted-foreground">
              Milestones are recorded dates and can never be in the future. Water baptism cannot come before salvation.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("firstVisitDate", "First visit", "date")}
              {text("salvationDate", "Salvation", "date")}
              {text("waterBaptismDate", "Water baptism", "date")}
              {text("membershipClassDate", "Membership class", "date")}
            </div>
          </div>
        )}

        {tab === "pastoral" && mayReadNotes && (
          <div className="space-y-3">
            <Field label="Pastoral care notes (confidential)" id="member-pastoral">
              <Textarea
                id="member-pastoral"
                value={draft.pastoralNotes ?? ""}
                onChange={(event) => set("pastoralNotes", event.target.value)}
                className="min-h-32 text-xs"
                placeholder="Prayer concerns, follow-ups, counselling notes…"
              />
            </Field>
            {!notesOnly && (
              <p className="text-[11px] text-muted-foreground">
                Only the roles with pastoral access read this note. Church Admins do not.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-border bg-muted/30 px-4 py-2.5">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} className="text-xs">
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy} className="text-xs">
          <Save className="h-3.5 w-3.5" />
          {busy ? "Saving…" : initial ? "Save changes" : "Add member"}
        </Button>
      </div>
    </form>
  );
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
