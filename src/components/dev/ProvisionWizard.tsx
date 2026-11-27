import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Globe,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Field } from "@/components/dev/dev-ui";
import {
  defaultChurchRoles,
  normalizeSlug,
  slugVerdict,
  subdomainFor,
  type ChurchRecord,
  type NewChurchDraft,
} from "@/lib/church-directory";
import { churchSubdomainFor, platformDomain } from "@/lib/platform-domain";
import { moduleCatalog } from "@/lib/roles-directory";
import {
  provisionStepMarks,
  stepsSummary,
  type ProvisionStep,
  type ProvisionStepStatus,
} from "@/lib/provisioning-steps";
import { LoginEmailHint } from "./LoginEmailHint";

/** One colour per step status — the symbol alone would not scan quickly. */
const provisionStepTone: Record<ProvisionStepStatus, string> = {
  ok: "bg-emerald-500/15 text-emerald-700",
  warning: "bg-amber-500/15 text-amber-700",
  failed: "bg-destructive/15 text-destructive",
  skipped: "bg-muted text-muted-foreground",
};

/** The console's own name for the provisioning draft. */
export type WizardDraft = NewChurchDraft;

const emptyDraft: WizardDraft = {
  name: "",
  slug: "",
  legalName: "",
  country: "Philippines",
  adminName: "",
  adminEmail: "",
  adminTitle: "Senior Pastor",
  modules: moduleCatalog.map((m) => m.id),
};

const steps = ["Identity", "First admin", "Modules", "Review"] as const;

const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A labelled control whose hint gives way to a plain-sentence error. */
function FieldRow({
  label,
  id,
  hint,
  error,
  children,
}: {
  label: string;
  id: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-[11px] font-medium text-foreground">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {error ? (
        <p className="mt-1 flex items-start gap-1 text-[10px] text-destructive">
          <AlertCircle className="mt-px h-3 w-3 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** One row of the review card: what it is on the left, the answer on the right. */
function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3 py-2">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-[11px] font-medium">{children}</span>
    </div>
  );
}

/**
 * Four-step provisioning wizard: identity → first admin → modules → review, then
 * an honest success screen.
 *
 * Everything is checked here before the server is called — the address against the
 * same rule the server enforces, the email against one pattern — so a mistake is
 * caught while the person is still looking at the box, not after a round trip.
 */
export function ProvisionWizard({
  open,
  existing,
  onClose,
  onCreate,
}: {
  open: boolean;
  existing: ChurchRecord[];
  onClose: () => void;
  onCreate: (
    draft: WizardDraft,
  ) => Promise<{ ok: boolean; error?: string; warning?: string; steps?: ProvisionStep[] }>;
}) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<WizardDraft>(emptyDraft);
  const [slugTouched, setSlugTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    name: string;
    url: string;
    warning?: string;
    steps?: ProvisionStep[];
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const takenSlugs = existing.map((church) => church.slug);
  // The address follows the church name until somebody types their own, so the
  // box fills in visibly instead of a hidden value being used behind it.
  const address = slugTouched ? normalizeSlug(form.slug) : normalizeSlug(form.name);
  const addressVerdict = slugVerdict(address, takenSlugs);
  const portalUrl = address ? churchSubdomainFor(address) : "";
  const adminStarted = Boolean(form.adminName.trim() || form.adminEmail.trim());
  const adminEmailOk = emailPattern.test(form.adminEmail.trim());

  function reset() {
    setStep(0);
    setForm(emptyDraft);
    setSlugTouched(false);
    setAttempted(false);
    setError(null);
    setBusy(false);
    setCreated(null);
    setCopied(false);
  }

  function close() {
    reset();
    onClose();
  }

  function set<K extends keyof WizardDraft>(key: K, value: WizardDraft[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function toggleModule(id: string) {
    setForm((prev) => ({
      ...prev,
      modules: prev.modules.includes(id)
        ? prev.modules.filter((m) => m !== id)
        : [...prev.modules, id],
    }));
  }

  /** Why this step cannot go forward, or null when it can. */
  function stepProblem(): string | null {
    if (step === 0) {
      if (form.name.trim().length < 2) return "Give the church a name first.";
      if (!addressVerdict.ok) return addressVerdict.message;
    }
    if (step === 1 && adminStarted) {
      if (!form.adminName.trim()) return "Enter the admin's name, or clear the email to skip.";
      if (!adminEmailOk) return "Enter a valid email address for the admin.";
    }
    return null;
  }

  function next() {
    setAttempted(true);
    const problem = stepProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setAttempted(false);
    setStep((s) => Math.min(steps.length - 1, s + 1));
  }

  function back() {
    setError(null);
    setAttempted(false);
    setStep((s) => Math.max(0, s - 1));
  }

  async function submit() {
    setAttempted(true);
    const problem = stepProblem();
    if (problem) {
      setError(problem);
      setStep(0);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onCreate({ ...form, slug: address });
      if (!result.ok) {
        setError(result.error ?? "Could not provision this church.");
        setBusy(false);
        return;
      }
      setCreated({
        name: form.name.trim(),
        url: portalUrl,
        ...(result.warning ? { warning: result.warning } : {}),
        ...(result.steps ? { steps: result.steps } : {}),
      });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(`https://${portalUrl}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const nameTouched = attempted || form.name.trim().length > 0;
  const nameError = nameTouched && form.name.trim().length < 2 ? "Give the church a name." : null;
  const addressError = attempted && !addressVerdict.ok ? addressVerdict.message : null;
  const adminError =
    attempted && adminStarted && !adminEmailOk ? "That email does not look right." : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        // A half-finished subscription must not be dismissed with a stray click.
        if (!nextOpen && !busy) close();
      }}
    >
      <DialogContent className="max-w-2xl gap-0 p-0">
        {created ? (
          <div className="px-6 py-8">
            <div className="flex flex-col items-center text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <DialogTitle className="mt-4 text-base">{created.name} is live</DialogTitle>
              <DialogDescription className="mt-1 max-w-sm text-[11px]">
                The tenant, its default roles and its portal address exist now. Your console list
                has already been updated.
              </DialogDescription>
            </div>

            <div className="mx-auto mt-5 max-w-md">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Portal address
              </p>
              <div className="mt-1 flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{created.url}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  onClick={copyUrl}
                >
                  {copied ? (
                    <>
                      <Check className="mr-1 h-3 w-3" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="mr-1 h-3 w-3" /> Copy
                    </>
                  )}
                </Button>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">
                Live within a minute of the DNS wildcard — no per-church setup.
              </p>

              {created.steps && created.steps.length > 0 ? (
                <div className="mt-4 overflow-hidden rounded-md border border-border">
                  <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3 py-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      What was set up
                    </p>
                    <span className="text-[10px] text-muted-foreground">
                      {stepsSummary(created.steps).ok} of {stepsSummary(created.steps).total} done
                    </span>
                  </div>
                  <ul className="divide-y divide-border">
                    {created.steps.map((step) => (
                      <li key={step.id} className="flex items-start gap-2 px-3 py-1.5">
                        <span
                          aria-hidden="true"
                          className={`mt-px grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-semibold ${provisionStepTone[step.status]}`}
                        >
                          {provisionStepMarks[step.status]}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium leading-tight">
                            <span className="sr-only">{step.status}: </span>
                            {step.label}
                          </p>
                          <p className="text-[10px] leading-tight text-muted-foreground">
                            {step.detail}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {created.warning ? (
                <p className="mt-3 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700">
                  <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
                  Finish the steps marked above from this church's pane — nothing needs re-creating.
                </p>
              ) : (
                <p className="mt-3 flex items-start gap-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                  <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" />
                  {form.adminEmail.trim()
                    ? `An invitation and a welcome email are on their way to ${form.adminEmail.trim()}. No password was stored.`
                    : "No first admin yet — invite one from the church pane whenever you are ready."}
                </p>
              )}
            </div>

            <DialogFooter className="mt-6 border-t border-border pt-4">
              <Button variant="outline" size="sm" className="text-xs" onClick={reset}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Provision another
              </Button>
              <Button size="sm" className="text-xs" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <DialogHeader className="border-b border-border px-5 py-4 text-left">
              <DialogTitle className="text-sm">Provision a new church</DialogTitle>
              <DialogDescription className="text-[11px]">
                Creates the tenant, its default roles, its WorkOS organization and the first admin
                invitation — in one step, and cannot be undone from here.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/20 px-5 py-2">
              {steps.map((label, index) => {
                const done = index < step;
                const current = index === step;
                return (
                  <div key={label} className="flex items-center gap-1.5">
                    <span
                      aria-current={current ? "step" : undefined}
                      className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        current
                          ? "bg-primary/10 text-foreground"
                          : done
                            ? "text-muted-foreground"
                            : "text-muted-foreground/60"
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : current ? (
                        <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                          {index + 1}
                        </span>
                      ) : (
                        <Circle className="h-3.5 w-3.5" />
                      )}
                      {label}
                    </span>
                    {index < steps.length - 1 && (
                      <span aria-hidden="true" className="text-[10px] text-muted-foreground/50">
                        /
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div
              className="max-h-[56vh] space-y-3.5 overflow-y-auto px-5 py-4"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !busy) {
                  event.preventDefault();
                  if (step < steps.length - 1) next();
                  else void submit();
                }
              }}
            >
              {step === 0 && (
                <>
                  <FieldRow
                    label="Church name"
                    id="church-name"
                    error={nameError}
                    hint="Shown across top bars, certificates and the members' portal."
                  >
                    <Input
                      id="church-name"
                      className="h-9 text-xs"
                      value={form.name}
                      onChange={(e) => set("name", e.target.value)}
                      placeholder="Grace Community Church"
                      autoFocus
                      autoComplete="off"
                    />
                  </FieldRow>

                  <FieldRow
                    label="Portal address"
                    id="church-slug"
                    error={addressError}
                    hint={
                      slugTouched
                        ? "Lowercase letters, digits and dashes. This becomes their permanent address."
                        : "Follows the church name — edit it to choose a different address."
                    }
                  >
                    <div
                      className={`flex items-center overflow-hidden rounded-md border bg-background ${
                        addressError
                          ? "border-destructive/60"
                          : "border-input focus-within:ring-2 focus-within:ring-ring/30"
                      }`}
                    >
                      <span className="select-none pl-2.5 pr-1 text-[11px] text-muted-foreground">
                        https://
                      </span>
                      <input
                        id="church-slug"
                        className="h-9 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none"
                        value={slugTouched ? form.slug : address}
                        onChange={(e) => {
                          setSlugTouched(true);
                          set("slug", e.target.value);
                        }}
                        placeholder="grace"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <span className="select-none pl-1 pr-2.5 text-[11px] text-muted-foreground">
                        .{platformDomain()}
                      </span>
                    </div>
                  </FieldRow>

                  <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
                    <div className="min-w-0">
                      {address && addressVerdict.ok ? (
                        <p className="flex items-center gap-1.5 text-[11px] text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          Available — <span className="font-mono">{portalUrl}</span>
                        </p>
                      ) : (
                        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Globe className="h-3.5 w-3.5 shrink-0" />
                          Their free address appears here as you type the name.
                        </p>
                      )}
                    </div>
                    {slugTouched &&
                      normalizeSlug(form.name) &&
                      form.slug !== normalizeSlug(form.name) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 shrink-0 px-2 text-[10px]"
                          onClick={() => {
                            setSlugTouched(false);
                            set("slug", "");
                          }}
                        >
                          Use "{normalizeSlug(form.name)}"
                        </Button>
                      )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <FieldRow
                      label="Legal name"
                      id="church-legal"
                      hint="Optional — for receipts and certificates."
                    >
                      <Input
                        id="church-legal"
                        className="h-9 text-xs"
                        value={form.legalName}
                        onChange={(e) => set("legalName", e.target.value)}
                        placeholder="Grace Community Church Inc."
                      />
                    </FieldRow>
                    <FieldRow label="Country / region" id="church-country">
                      <Input
                        id="church-country"
                        className="h-9 text-xs"
                        value={form.country}
                        onChange={(e) => set("country", e.target.value)}
                      />
                    </FieldRow>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                    Optional. Leave both boxes empty to provision the church now and invite its
                    first admin later — nothing is lost either way.
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FieldRow
                      label="Admin name"
                      id="admin-name"
                      error={
                        attempted && adminStarted && !form.adminName.trim()
                          ? "Enter their name."
                          : null
                      }
                    >
                      <Input
                        id="admin-name"
                        className="h-9 text-xs"
                        value={form.adminName}
                        onChange={(e) => set("adminName", e.target.value)}
                        placeholder="Ptr. Juan Dela Cruz"
                        autoFocus
                        autoComplete="off"
                      />
                    </FieldRow>
                    <FieldRow
                      label="Admin email"
                      id="admin-email"
                      error={adminError}
                      hint="WorkOS emails the invitation here."
                    >
                      <Input
                        id="admin-email"
                        type="email"
                        className="h-9 text-xs"
                        value={form.adminEmail}
                        onChange={(e) => set("adminEmail", e.target.value)}
                        placeholder="juan@gracechurch.ph"
                        autoComplete="off"
                      />
                      {/* Says, while typing, whether this address is a new login
                          or one that already opens another church. */}
                      <LoginEmailHint email={form.adminEmail} />
                    </FieldRow>
                  </div>
                  <FieldRow
                    label="Seat / title"
                    id="admin-title"
                    hint="Sets the role this admin lands on."
                  >
                    <select
                      id="admin-title"
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                      value={form.adminTitle}
                      onChange={(e) => set("adminTitle", e.target.value)}
                    >
                      {["Senior Pastor", "Church Administrator", "Tenant Owner"].map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                  <p className="flex items-start gap-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                    <Lock className="mt-px h-3.5 w-3.5 shrink-0" />
                    No password is stored anywhere. The admin signs in through WorkOS, and the
                    default roles {defaultChurchRoles.join(", ")} are created automatically.
                  </p>
                </>
              )}

              {step === 2 && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[11px] text-muted-foreground">
                      {form.modules.length} of {moduleCatalog.length} modules enabled. Roles still
                      decide what each person may do inside them.
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-[10px]"
                      onClick={() =>
                        set(
                          "modules",
                          form.modules.length === moduleCatalog.length
                            ? []
                            : moduleCatalog.map((m) => m.id),
                        )
                      }
                    >
                      {form.modules.length === moduleCatalog.length ? "Clear all" : "Enable all"}
                    </Button>
                  </div>
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                    {moduleCatalog.map((module) => (
                      <label
                        key={module.id}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5 text-xs hover:bg-muted/50"
                      >
                        <span className="min-w-0 truncate">{module.name}</span>
                        <Switch
                          checked={form.modules.includes(module.id)}
                          onCheckedChange={() => toggleModule(module.id)}
                        />
                      </label>
                    ))}
                  </div>
                  {form.modules.length === 0 && (
                    <p className="flex items-start gap-1.5 text-[10px] text-amber-700">
                      <AlertCircle className="mt-px h-3 w-3 shrink-0" />
                      With no modules this church opens to an empty portal. You can change this
                      later.
                    </p>
                  )}
                </>
              )}

              {step === 3 && (
                <>
                  <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
                    <SummaryRow label="Church name">{form.name.trim()}</SummaryRow>
                    <SummaryRow label="Portal address">
                      <span className="font-mono">{portalUrl}</span>
                    </SummaryRow>
                    {form.legalName.trim() && (
                      <SummaryRow label="Legal name">{form.legalName.trim()}</SummaryRow>
                    )}
                    {form.country.trim() && (
                      <SummaryRow label="Country / region">{form.country.trim()}</SummaryRow>
                    )}
                    <SummaryRow label="First admin">
                      {adminStarted ? (
                        <span>
                          {form.adminName.trim()} · {form.adminEmail.trim().toLowerCase()}
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            {form.adminTitle}
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">None yet — invite later</span>
                      )}
                    </SummaryRow>
                    <SummaryRow label="Modules">
                      {form.modules.length} of {moduleCatalog.length}
                    </SummaryRow>
                    <SummaryRow label="Roles created">{defaultChurchRoles.length}</SummaryRow>
                  </div>
                  <p className="flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700">
                    <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
                    Provisioning writes the tenant to the database and creates a WorkOS
                    organization. Check the address above — it becomes permanent.
                  </p>
                  {busy && (
                    <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Creating the church, its roles, the WorkOS organization and the invitation…
                    </p>
                  )}
                </>
              )}

              {error && (
                <p
                  role="alert"
                  className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
                >
                  <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
                  {error}
                </p>
              )}
            </div>

            <DialogFooter className="border-t border-border px-5 py-3">
              <span className="mr-auto text-[10px] text-muted-foreground">
                Step {step + 1} of {steps.length}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={close}
                disabled={busy}
              >
                Cancel
              </Button>
              {step > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={back}
                  disabled={busy}
                >
                  <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                  Back
                </Button>
              )}
              {step < steps.length - 1 ? (
                <Button size="sm" className="text-xs" onClick={next} disabled={busy}>
                  Continue
                  <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button size="sm" className="text-xs" onClick={submit} disabled={busy}>
                  {busy ? (
                    <>
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      Provisioning…
                    </>
                  ) : (
                    <>
                      <Check className="mr-1 h-3.5 w-3.5" />
                      Provision church
                    </>
                  )}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Adds a second admin to a church that already exists. */
export function InviteAdminDialog({
  church,
  onClose,
  onInvite,
}: {
  church: ChurchRecord | null;
  onClose: () => void;
  onInvite: (
    churchId: string,
    admin: { fullName: string; email: string; title: string },
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [form, setForm] = useState({ fullName: "", email: "", title: "Church Administrator" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function invite() {
    if (!church) return;
    if (!form.fullName.trim()) return setError("Admin name is required.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email))
      return setError("Enter a valid admin email.");
    setBusy(true);
    setError(null);
    const result = await onInvite(church.id, {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      title: form.title,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? "The login could not be created.");
    setForm({ fullName: "", email: "", title: "Church Administrator" });
  }

  return (
    <Dialog
      open={church !== null}
      onOpenChange={(open) => {
        if (!open) {
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">Add an admin</DialogTitle>
          <DialogDescription className="text-[11px]">
            {church?.name} — the credentials are mailed through Resend. WorkOS sends nothing.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Field label="Admin name" id="invite-name">
            <Input
              id="invite-name"
              className="h-8 text-xs"
              value={form.fullName}
              onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
            />
          </Field>
          <Field label="Admin email" id="invite-email">
            <Input
              id="invite-email"
              className="h-8 text-xs"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              placeholder="pastor@church.ph"
            />
            {/* The same pre-flight as the wizard: an address that already signs
                in is linked rather than invited again. */}
            <LoginEmailHint email={form.email} />
          </Field>
          {error && <p className="text-[11px] text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" className="text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" className="text-xs" onClick={invite} disabled={busy}>
            {busy ? "Creating…" : "Create login and mail it"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Placeholder rail for a brand-new platform — one real action, honest copy. */
export function NoChurches({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-card">
      <div className="flex flex-col items-center px-6 py-16 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-full border border-border bg-muted/40 text-muted-foreground">
          <Building2 className="h-5 w-5" />
        </span>
        <h2 className="mt-4 text-sm font-semibold">No churches yet</h2>
        <p className="mt-1 max-w-sm text-[11px] text-muted-foreground">
          Provision the first tenant. You will pick their identity, their first admin and the
          modules they paid for.
        </p>
        <Button size="sm" className="mt-5 text-xs" onClick={onCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" />
          Create New Church
        </Button>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3 w-3" /> WorkOS identity
          </span>
          <span className="inline-flex items-center gap-1">
            <Globe className="h-3 w-3" /> Own subdomain
          </span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3 w-3" /> Default roles
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" /> {subdomainFor({ slug: "grace" })} style URLs
          </span>
        </div>
      </div>
    </div>
  );
}

export function ClearSearch({ onClear }: { onClear: () => void }) {
  return (
    <Button variant="outline" size="sm" className="text-xs" onClick={onClear}>
      <X className="mr-1 h-3.5 w-3.5" />
      Clear search
    </Button>
  );
}
