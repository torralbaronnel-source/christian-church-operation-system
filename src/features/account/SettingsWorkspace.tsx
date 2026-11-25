import { useEffect, useState } from "react";
import {
  Bell,
  Building2,
  Check,
  KeyRound,
  Loader2,
  Lock,
  SlidersHorizontal,
  ShieldCheck,
  User,
} from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { useAuth } from "@/lib/auth-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  accountDensities,
  densityLabels,
  displayTitle,
  landingOptions,
  profileInitials,
  themeModeLabels,
  themeModes,
  themePrefersDark,
  type AccountDensity,
  type AccountDraft,
  type AccountPass,
  type AccountProfile,
  type ThemeMode,
} from "./account-directory";
import { getAccountPassFn, getAccountProfileFn, saveAccountProfileFn } from "./account.functions";
import { PasswordSecurityCard } from "@/components/PasswordSecurityCard";
import { settingsSections, type SettingsSectionId } from "@/lib/section-nav";

const fieldClass =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

// Which inputs live in which part, so "Save changes" writes the whole record
// from any part and nothing is silently dropped because it was off screen.
const sectionIcons = { profile: User, security: KeyRound, preferences: SlidersHorizontal, notifications: Bell, church: Building2 };

export function SettingsWorkspace() {
  const auth = useAuth();
  const [profile, setProfile] = useState<AccountProfile | undefined>(undefined);
  const [draft, setDraft] = useState<AccountDraft | undefined>(undefined);
  const [status, setStatus] = useState<"loading" | "ready" | "saving">("loading");
  const [error, setError] = useState<string | undefined>(undefined);
  const [saved, setSaved] = useState<string | undefined>(undefined);
  // undefined = still asking, null = no member record linked to this login.
  const [pass, setPass] = useState<AccountPass | null | undefined>(undefined);

  // Settings are divided into parts, and the address says which part is open so
  // a shared link lands on the same screen and a reload keeps its place.
  const section = useRouterState({
    select: (state) => ((state.location.search as { section?: string }).section ?? "profile") as SettingsSectionId,
  });

  useEffect(() => {
    let alive = true;
    getAccountPassFn()
      .then((next) => {
        if (alive) setPass(next);
      })
      .catch(() => {
        if (alive) setPass(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Preview the theme as soon as it is picked, so nobody has to save first to
  // find out whether the dark palette suits them.
  useEffect(() => {
    if (!draft) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    document.documentElement.classList.toggle("dark", themePrefersDark(draft.themeMode, media.matches));
  }, [draft?.themeMode]);

  useEffect(() => {
    let alive = true;
    getAccountProfileFn()
      .then((next) => {
        if (!alive) return;
        setProfile(next);
        setDraft(toDraft(next));
        setStatus("ready");
      })
      .catch(() => {
        if (!alive) return;
        setError("Could not load your account details. Reload the page to try again.");
        setStatus("ready");
      });
    return () => {
      alive = false;
    };
  }, []);

  const patch = (changes: Partial<AccountDraft>) =>
    setDraft((current) => (current ? { ...current, ...changes } : current));

  async function save() {
    if (!draft) return;
    setStatus("saving");
    setError(undefined);
    setSaved(undefined);
    const result = await saveAccountProfileFn({ data: draft });
    if (!result.ok) {
      setError(result.error);
      setStatus("ready");
      return;
    }
    setProfile(result.data);
    setDraft(toDraft(result.data));
    setSaved("Saved. Your account card now shows these details.");
    setStatus("ready");
  }

  if (status === "loading" || !draft) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-10 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your account…
      </div>
    );
  }

  const user = auth.authenticated ? auth.user : undefined;
  const roleLabel = user?.role?.trim() || "Member";
  const titleLabel = draft.jobTitle?.trim() || "No title assigned by admin";
  const canManageRoles = Boolean(user?.permissions["users-roles"]?.["write"]);
  // The church profile is church administration, not a personal preference: an
  // ordinary member never sees it, whether or not they stumble on the address.
  const canEditChurch = Boolean(user?.permissions["settings"]?.["write"]);
  const openSection: SettingsSectionId =
    section === "church" && !canEditChurch ? "profile" : section;
  const active = settingsSections.find((entry) => entry.id === openSection) ?? settingsSections[0]!;
  const ActiveIcon = active.icon;

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" subtitle="Your account, your credentials, and how the console behaves for you." />

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          {error}
        </div>
      )}
      {saved && (
        <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
          <Check className="h-3.5 w-3.5" /> {saved}
        </div>
      )}

      <section className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
            {profileInitials({ fullName: draft.fullName })}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{draft.fullName.trim() || "Your account"}</p>
            <p className="truncate text-[10px] text-muted-foreground">
              {roleLabel} · {titleLabel}
            </p>
          </div>
          <span className="ml-auto flex items-center gap-1 rounded-md border border-dashed border-input px-2 py-1 text-[10px] text-muted-foreground">
            <ShieldCheck className="h-3 w-3 text-primary" />
            {pass === undefined ? "Checking pass…" : (pass?.memberNo ?? "No member record linked")}
          </span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto px-4 py-2 lg:hidden">
          {settingsSections
            .filter((entry) => !entry.adminOnly || canEditChurch)
            .map((entry) => (
              <Link
                key={entry.id}
                to="/settings"
                search={(previous: Record<string, unknown>) => ({
                  ...previous,
                  section: entry.id === "profile" ? undefined : entry.id,
                })}
                className={`flex min-h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium ${
                  openSection === entry.id
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border text-muted-foreground"
                }`}
              >
                <entry.icon className="h-3.5 w-3.5" />
                {entry.label}
              </Link>
            ))}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <ActiveIcon className="h-3.5 w-3.5 text-muted-foreground" />
          <div>
            <p className="text-xs font-semibold">{active.label}</p>
            <p className="text-[10px] text-muted-foreground">{sectionBlurb(openSection)}</p>
          </div>
        </div>

        {openSection === "profile" && (
          <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
            <Field label="Full name" id="account-name">
              <Input
                id="account-name"
                value={draft.fullName}
                onChange={(event) => patch({ fullName: event.target.value })}
                placeholder="Ptr. Juan Dela Cruz"
                className={fieldClass}
              />
            </Field>
            <Field label="Assigned church role" id="account-role">
              <LockedField icon={<ShieldCheck className="h-3 w-3 text-primary" />} value={roleLabel} />
            </Field>
            <Field label="Official title" id="account-title">
              <LockedField icon={<Lock className="h-3 w-3" />} value={titleLabel} />
            </Field>
            <Field label="Email" id="account-email">
              <Input
                id="account-email"
                type="email"
                value={draft.email ?? ""}
                onChange={(event) => patch({ email: event.target.value })}
                placeholder="pastor@church.ph"
                className={fieldClass}
              />
            </Field>
            <Field label="Phone" id="account-phone">
              <Input
                id="account-phone"
                value={draft.phone ?? ""}
                onChange={(event) => patch({ phone: event.target.value })}
                placeholder="+63 917 123 4567"
                className={fieldClass}
              />
            </Field>
            <Field
              label="Permanent member ID"
              id="account-member-no"
              hint="The number on your church pass. Assigned by the church."
            >
              <LockedField
                icon={<ShieldCheck className="h-3 w-3 text-primary" />}
                value={pass === undefined ? "Checking…" : (pass?.memberNo ?? "No member record linked")}
              />
            </Field>
            <Field label="Emergency contact name" id="account-emergency-name">
              <Input
                id="account-emergency-name"
                value={draft.emergencyContactName ?? ""}
                onChange={(event) => patch({ emergencyContactName: event.target.value })}
                placeholder="Maria Dela Cruz"
                className={fieldClass}
              />
            </Field>
            <Field
              label="Emergency contact number"
              id="account-emergency-phone"
              hint="Used by leaders at events and camps, never shared publicly."
            >
              <Input
                id="account-emergency-phone"
                value={draft.emergencyContactPhone ?? ""}
                onChange={(event) => patch({ emergencyContactPhone: event.target.value })}
                placeholder="0917 000 0000"
                className={fieldClass}
              />
            </Field>
            <p className="col-span-full flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
              Roles and official titles are assigned by church administrators.
              {canManageRoles && (
                <Link to="/users-roles" className="font-medium text-primary hover:underline">
                  Manage permissions →
                </Link>
              )}
            </p>
          </div>
        )}

        {openSection === "security" && (
          <div className="space-y-2 px-4 py-3">
            <PasswordSecurityCard />
            <p className="text-[10px] text-muted-foreground">
              Your sign-in is held by the identity provider, not by this page, so a password change here
              applies everywhere you sign in.
            </p>
          </div>
        )}

        {openSection === "preferences" && (
          <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
            <Field label="Theme" id="account-theme">
              <select
                id="account-theme"
                value={draft.themeMode}
                onChange={(event) => patch({ themeMode: event.target.value as ThemeMode })}
                className={`${fieldClass} w-full`}
              >
                {themeModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {themeModeLabels[mode]}
                    {mode === "dark" ? " (tech booth)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Table density" id="account-density">
              <select
                id="account-density"
                value={draft.density}
                onChange={(event) => patch({ density: event.target.value as AccountDensity })}
                className={`${fieldClass} w-full`}
              >
                {accountDensities.map((density) => (
                  <option key={density} value={density}>
                    {densityLabels[density]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Start page" id="account-landing">
              <select
                id="account-landing"
                value={draft.landingPath}
                onChange={(event) => patch({ landingPath: event.target.value })}
                className={`${fieldClass} w-full`}
              >
                {landingOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="space-y-2 sm:col-span-2">
              <Toggle
                id="account-collapsed"
                label="Start with the sidebar collapsed"
                text="The menu opens to icons only; the toggle stays at the top."
                checked={draft.sidebarCollapsed}
                onChange={(next) => patch({ sidebarCollapsed: next })}
              />
              <Toggle
                id="account-clock"
                label="Use 24-hour times"
                text="Attendance and finance timestamps show 14:05 instead of 2:05 PM."
                checked={draft.clock24h}
                onChange={(next) => patch({ clock24h: next })}
              />
              <Toggle
                id="account-scanner-beep"
                label="Sound a chime on a good scan"
                text="The attendance desk beeps when a member's pass is read."
                checked={draft.scannerBeep}
                onChange={(next) => patch({ scannerBeep: next })}
              />
            </div>
          </div>
        )}

        {openSection === "notifications" && (
          <div className="space-y-2 px-4 py-3">
            <Toggle
              id="account-lineup-alerts"
              label="Sunday lineup alerts"
              text="A heads-up three days before a service you are scheduled for."
              checked={draft.lineupAlerts}
              onChange={(next) => patch({ lineupAlerts: next })}
            />
            <Toggle
              id="account-event-reminders"
              label="Event and rehearsal reminders"
              text="Reminders for ministry meetings and rehearsals you are part of."
              checked={draft.eventReminders}
              onChange={(next) => patch({ eventReminders: next })}
            />
            <Toggle
              id="account-giving-receipts"
              label="Giving receipts"
              text="An email acknowledgement after a tithe or offering you recorded."
              checked={draft.givingReceipts}
              onChange={(next) => patch({ givingReceipts: next })}
            />
            <p className="text-[10px] text-muted-foreground">
              Church-wide announcements are always sent, because they carry service changes and
              emergencies.
            </p>
          </div>
        )}

        {openSection === "church" && (
          <div className="space-y-3 px-4 py-3">
            <Field label="Church name" id="account-church" hint="Shown on printed passes, certificates and reports.">
              <LockedField icon={<Building2 className="h-3 w-3" />} value={draft.churchName ?? "Not set"} />
            </Field>
            {/* The church's own name comes from the church record, not from this
                form, so it is shown as a fact rather than a box that would save
                nothing. The place to change it is Church branding. */}
            <p className="text-[10px] text-muted-foreground">
              This is the church the console is signed in to. The address, campus city, logo and custom
              domain are all edited in Church branding.
            </p>
            <Link to="/branding" className="inline-flex text-[11px] font-medium text-primary hover:underline">
              Open Church branding →
            </Link>
          </div>
        )}
      </section>

      {(openSection === "profile" || openSection === "preferences" || openSection === "notifications") && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="text-xs" disabled={status === "saving"} onClick={() => void save()}>
            {status === "saving" ? "Saving…" : "Save changes"}
          </Button>
          {profile && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs"
              disabled={status === "saving"}
              onClick={() => {
                setDraft(toDraft(profile));
                setSaved(undefined);
                setError(undefined);
              }}
            >
              Reset
            </Button>
          )}
          <span className="text-[10px] text-muted-foreground">
            Saved on the server, so it survives a reload and other devices.
          </span>
        </div>
      )}
    </div>
  );
}

/** One line saying what a part is for, shown beside its title. */
function sectionBlurb(section: SettingsSectionId): string {
  switch (section) {
    case "security":
      return "Your password, and every device that is still signed in.";
    case "preferences":
      return "How the console looks and where it opens for you.";
    case "notifications":
      return "Which ministry messages reach you.";
    case "church":
      return "The church details printed on passes and certificates.";
    default:
      return "Who you are in this church, and how leaders may reach you.";
  }
}

function toDraft(profile: AccountProfile): AccountDraft {
  return {
    fullName: profile.fullName,
    jobTitle: profile.jobTitle,
    email: profile.email,
    phone: profile.phone,
    churchName: profile.churchName,
    density: profile.density,
    landingPath: profile.landingPath,
    sidebarCollapsed: profile.sidebarCollapsed,
    clock24h: profile.clock24h,
    themeMode: profile.themeMode,
    scannerBeep: profile.scannerBeep,
    lineupAlerts: profile.lineupAlerts,
    eventReminders: profile.eventReminders,
    givingReceipts: profile.givingReceipts,
    emergencyContactName: profile.emergencyContactName,
    emergencyContactPhone: profile.emergencyContactPhone,
  };
}

function Field({
  label,
  id,
  hint,
  children,
}: {
  label: string;
  id: string;
  hint?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[10px] font-medium uppercase text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function LockedField({ icon, value }: { icon: React.ReactNode; value: string }) {
  return (
    <div
      role="textbox"
      aria-readonly="true"
      tabIndex={0}
      className="flex h-8 cursor-default items-center gap-1.5 rounded-md border border-dashed border-input bg-muted/30 px-2 text-xs text-muted-foreground"
    >
      {icon}
      <span className="truncate select-all">{value}</span>
    </div>
  );
}

function Toggle({
  id,
  label,
  text,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  text: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
      />
      <span className="min-w-0">
        <span className="block text-[11px] font-medium">{label}</span>
        <span className="block text-[10px] text-muted-foreground">{text}</span>
      </span>
    </label>
  );
}
