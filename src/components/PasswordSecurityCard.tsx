import { useState } from "react";
import { AlertCircle, Check, Eye, EyeOff, KeyRound, Loader2, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { passwordStrength, validatePassword } from "@/features/access-provisioning/credential-directory";
import { changeOwnPasswordFn } from "@/features/access-provisioning/provisioning.functions";

// One password screen for both portals: the church member in Settings and the
// platform staff member in the developer console. Both talk to the same endpoint
// and both live in WorkOS, so keeping one component means the rules, the meter
// and the wording can never drift apart.

const fieldClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function PasswordSecurityCard({
  heading = "Security & access credentials",
  note = "Manage your sign-in password. Your current one is checked on the server before anything changes.",
}: {
  heading?: string;
  note?: string;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  // One reveal per field: showing the password you typed must never show the
  // new one you are still deciding on.
  const [reveal, setReveal] = useState({ current: false, next: false, confirm: false });
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const strength = passwordStrength(next);
  const problem = next.length === 0 ? null : validatePassword(next);
  const mismatch =
    confirm.length > 0 && next !== confirm ? "The two new passwords do not match." : null;
  const filled =
    strength.tier === "empty"
      ? 0
      : strength.tier === "weak"
        ? 1
        : strength.tier === "fair"
          ? 2
          : strength.tier === "good"
            ? 3
            : 4;
  const meterColour =
    strength.tier === "strong"
      ? "bg-emerald-600"
      : strength.tier === "good"
        ? "bg-lime-500"
        : strength.tier === "fair"
          ? "bg-amber-500"
          : strength.tier === "weak"
            ? "bg-destructive"
            : "bg-muted";
  const ready = Boolean(current) && Boolean(next) && next === confirm && !problem && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const result = await changeOwnPasswordFn({
        currentPassword: current,
        newPassword: next,
        signOutOthers,
      });
      setSaved(result.message);
      setCurrent("");
      setNext("");
      setConfirm("");
      setReveal({ current: false, next: false, confirm: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your password.");
    } finally {
      setBusy(false);
    }
  }

  function secretField(params: {
    id: string;
    label: string;
    hint?: string | undefined;
    value: string;
    onChange: (value: string) => void;
    show: boolean;
    onToggle: () => void;
    autoComplete: string;
  }) {
    return (
      <div className="space-y-1">
        <Label htmlFor={params.id} className="text-[10px] font-medium uppercase text-muted-foreground">
          {params.label}
        </Label>
        <div className="relative">
          <Input
            id={params.id}
            type={params.show ? "text" : "password"}
            autoComplete={params.autoComplete}
            value={params.value}
            onChange={(event) => params.onChange(event.target.value)}
            className={`${fieldClass} pr-8`}
          />
          <button
            type="button"
            onClick={params.onToggle}
            aria-pressed={params.show}
            aria-label={params.show ? `Hide ${params.label}` : `Show ${params.label}`}
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {params.show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        {params.hint && <p className="text-[10px] text-muted-foreground">{params.hint}</p>}
      </div>
    );
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <Lock className="h-3.5 w-3.5 text-muted-foreground" />
          {heading}
        </p>
        <p className="text-[10px] text-muted-foreground">{note}</p>
      </div>

      <form className="px-4 py-3" onSubmit={(event) => void submit(event)}>
        <div className="mx-auto w-full max-w-md space-y-3">
          {secretField({
            id: "account-current-password",
            label: "Current password",
            hint: "Required to prove the account is yours.",
            value: current,
            onChange: setCurrent,
            show: reveal.current,
            onToggle: () => setReveal((state) => ({ ...state, current: !state.current })),
            autoComplete: "current-password",
          })}

          {secretField({
            id: "account-new-password",
            label: "New password",
            value: next,
            onChange: setNext,
            show: reveal.next,
            onToggle: () => setReveal((state) => ({ ...state, next: !state.next })),
            autoComplete: "new-password",
          })}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`h-1.5 flex-1 rounded-full ${index < filled ? meterColour : "bg-muted"}`}
                />
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground" aria-live="polite">
              {strength.tier === "empty"
                ? "At least 8 characters, with a number or a symbol."
                : `Strength: ${strength.label} (${strength.score}/100)`}
            </p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {strength.checks.map((check) => (
                <span
                  key={check.key}
                  className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
                    check.met
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-border bg-muted/40 text-muted-foreground"
                  }`}
                >
                  {check.met ? <Check className="h-3 w-3" /> : <span aria-hidden="true">•</span>}
                  {check.label}
                </span>
              ))}
            </div>
          </div>

          {secretField({
            id: "account-confirm-password",
            label: "Confirm new password",
            value: confirm,
            onChange: setConfirm,
            show: reveal.confirm,
            onToggle: () => setReveal((state) => ({ ...state, confirm: !state.confirm })),
            autoComplete: "new-password",
          })}

          {confirm.length > 0 && !mismatch && (
            <p className="flex items-center gap-1 text-[10px] text-emerald-700">
              <Check className="h-3 w-3" /> Passwords match
            </p>
          )}

          <label className="flex items-start gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-[11px]">
            <input
              type="checkbox"
              checked={signOutOthers}
              onChange={(event) => setSignOutOthers(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-primary"
            />
            <span>
              <span className="font-medium">Sign out of all other devices</span>
              <span className="block text-[10px] text-muted-foreground">
                Ends saved logins on phones and other computers. Recommended.
              </span>
            </span>
          </label>

          {(problem || mismatch) && !error && (
            <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
              {problem ?? mismatch}
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-[11px] text-destructive"
            >
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                aria-label="Dismiss the error"
                onClick={() => setError("")}
                className="rounded p-0.5 hover:bg-destructive/10"
              >
                <X className="h-3 w-3" />
              </button>
            </p>
          )}

          {saved && (
            <p className="flex items-start gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] text-emerald-800">
              <Check className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="flex-1">{saved}</span>
              <button
                type="button"
                aria-label="Dismiss the confirmation"
                onClick={() => setSaved("")}
                className="rounded p-0.5 hover:bg-emerald-100"
              >
                <X className="h-3 w-3" />
              </button>
            </p>
          )}

          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" className="text-xs" disabled={!ready}>
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              {busy ? "Updating…" : "Update password"}
            </Button>
            <span className="text-[10px] text-muted-foreground">
              You stay signed in here; other devices are asked to sign in again.
            </span>
          </div>
        </div>
      </form>
    </section>
  );
}
