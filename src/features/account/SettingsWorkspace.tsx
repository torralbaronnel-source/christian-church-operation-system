import { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Settings as SettingsIcon,
  ShieldCheck,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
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
import { changeOwnPasswordFn } from "@/features/access-provisioning/provisioning.functions";
import { validatePassword } from "@/features/access-provisioning/credential-directory";

const fieldClass =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function SettingsWorkspace() {
  const auth = useAuth();
  const [profile, setProfile] = useState<AccountProfile | undefined>(undefined);
  const [draft, setDraft] = useState<AccountDraft | undefined>(undefined);
  const [status, setStatus] = useState<"loading" | "ready" | "saving">("loading");
  const [error, setError] = useState<string | undefined>(undefined);
  const [saved, setSaved] = useState<string | undefined>(undefined);
  // undefined = still asking, null = no member record linked to this login.
  const [pass, setPass] = useState<AccountPass | null | undefined>(undefined);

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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        subtitle="Your profile details and how the console behaves for you."
      />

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

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-2.5">
            <p className="text-xs font-semibold">Profile</p>
            <p className="text-[10px] text-muted-foreground">
              Your name and title appear in the sidebar and page header.
            </p>
          </div>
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
              <LockedField
                icon={<ShieldCheck className="h-3 w-3 text-primary" />}
                value={roleLabel}
              />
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
            <Field
              label="Church name"
              id="account-church"
              hint="Shown on printed passes and reports."
            >
              <Input
                id="account-church"
                value={draft.churchName ?? ""}
                onChange={(event) => patch({ churchName: event.target.value })}
                placeholder="Grace Community Church"
                className={fieldClass}
              />
            </Field>
          </div>
          <p className="flex flex-wrap items-center gap-1 border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
            Roles and official titles are assigned by church administrators.
            {canManageRoles && (
              <Link to="/users-roles" className="font-medium text-primary hover:underline">
                Manage permissions →
              </Link>
            )}
          </p>
        </section>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-2.5">
            <p className="text-xs font-semibold">Preferences</p>
            <p className="text-[10px] text-muted-foreground">
              How the console opens and reads for you.
            </p>
          </div>
          <div className="space-y-3 px-4 py-3">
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
            <Toggle
              id="account-scanner-beep"
              label="Sound a chime on a good scan"
              text="The attendance desk beeps when a member's pass is read."
              checked={draft.scannerBeep}
              onChange={(next) => patch({ scannerBeep: next })}
            />
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Notifications</p>
          <p className="text-[10px] text-muted-foreground">
            Which ministry messages reach you. Church-wide announcements are always sent.
          </p>
        </div>
        <div className="space-y-3 px-4 py-3">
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
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Account card preview</p>
          <p className="text-[10px] text-muted-foreground">
            This is what the bottom-left of the sidebar shows.
          </p>
        </div>
        <div className="flex items-center gap-2.5 px-4 py-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
            {profileInitials({ fullName: draft.fullName })}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">
              {draft.fullName.trim() || "Your account"}
            </p>
            <p className="truncate text-[10px] text-muted-foreground">
              {displayTitle({ jobTitle: draft.jobTitle ?? null, email: draft.email ?? null })}
            </p>
          </div>
          <SettingsIcon className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
        </div>
      </section>

      <PasswordCard />

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="text-xs"
          disabled={status === "saving"}
          onClick={() => void save()}
        >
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
    </div>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const problem = next.length === 0 ? null : validatePassword(next);
  const mismatch =
    confirm.length > 0 && next !== confirm ? "The two new passwords do not match." : null;
  const ready = Boolean(current) && Boolean(next) && next === confirm && !problem && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const result = await changeOwnPasswordFn({ currentPassword: current, newPassword: next });
      setSaved(result.message);
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your password.");
    } finally {
      setBusy(false);
    }
  }

  function input(value: string, onChange: (value: string) => void, label: string, id: string) {
    return (
      <Field label={label} id={id}>
        <Input
          id={id}
          type={reveal ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={fieldClass}
        />
      </Field>
    );
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div>
          <p className="text-xs font-semibold">Security &amp; password</p>
          <p className="text-[10px] text-muted-foreground">
            Update your password. Your current one is checked on the server before anything changes.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setReveal((value) => !value)}
        >
          {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {reveal ? "Hide" : "Show"}
        </Button>
      </div>
      <form
        className="grid gap-3 px-4 py-3 sm:grid-cols-3"
        onSubmit={(event) => void submit(event)}
      >
        {input(current, setCurrent, "Current password", "account-current-password")}
        {input(next, setNext, "New password", "account-new-password")}
        {input(confirm, setConfirm, "Confirm new password", "account-confirm-password")}
        <div className="sm:col-span-3 space-y-2">
          <p className="text-[10px] text-muted-foreground">
            At least 8 characters, with a number or a symbol.
          </p>
          {(problem || mismatch) && (
            <p role="alert" className="text-[11px] text-destructive">
              {problem ?? mismatch}
            </p>
          )}
          {error && (
            <p role="alert" className="text-[11px] text-destructive">
              {error}
            </p>
          )}
          {saved && (
            <p className="flex items-center gap-1.5 text-[11px] text-emerald-700">
              <Check className="h-3.5 w-3.5" /> {saved}
            </p>
          )}
          <Button type="submit" size="sm" className="text-xs" disabled={!ready}>
            <KeyRound className="h-3.5 w-3.5" />
            {busy ? "Updating…" : "Update password"}
          </Button>
        </div>
      </form>
    </section>
  );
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
  hint?: string;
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
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2"
    >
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
