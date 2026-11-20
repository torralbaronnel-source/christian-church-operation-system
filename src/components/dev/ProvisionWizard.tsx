import { useState } from "react";
import {
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Globe,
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
  normalizeSlug,
  subdomainFor,
  defaultChurchRoles,
  type ChurchRecord,
} from "@/lib/church-directory";
import { churchSubdomainFor } from "@/lib/platform-domain";
import { moduleCatalog } from "@/lib/roles-directory";

export type WizardDraft = {
  name: string;
  slug: string;
  legalName: string;
  country: string;
  adminName: string;
  adminEmail: string;
  adminTitle: string;
  modules: string[];
};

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

const steps = ["Church identity", "First admin", "Modules"] as const;

/**
 * Three-step provisioning wizard: identity → first admin (through WorkOS) → the
 * modules their subscription includes. Everything is validated here before the
 * server is called, so a bad slug never reaches the database.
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
  onCreate: (draft: WizardDraft) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<WizardDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slug = normalizeSlug(form.slug || form.name);

  function reset() {
    setStep(0);
    setForm(emptyDraft);
    setError(null);
    setBusy(false);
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

  function next() {
    if (step === 0) {
      if (!form.name.trim()) return setError("Church name is required.");
      if (!slug) return setError("Slug is required.");
      if (existing.some((c) => c.slug === slug)) return setError("That slug is already used.");
    }
    if (step === 1) {
      const hasAdmin = form.adminName.trim() && form.adminEmail.trim();
      if (hasAdmin && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.adminEmail)) {
        return setError("Enter a valid admin email.");
      }
    }
    setError(null);
    setStep((s) => Math.min(steps.length - 1, s + 1));
  }

  async function submit() {
    setBusy(true);
    setError(null);
    const hasAdmin = form.adminName.trim() && form.adminEmail.trim();
    if (hasAdmin && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.adminEmail)) {
      setBusy(false);
      setStep(1);
      return setError("Enter a valid admin email.");
    }
    try {
      const result = await onCreate({
        ...form,
        name: form.name.trim(),
        slug,
        legalName: form.legalName.trim(),
        country: form.country.trim(),
        adminName: form.adminName.trim(),
        adminEmail: form.adminEmail.trim(),
      });
      if (!result.ok) {
        setError(result.error ?? "Could not provision this church.");
        return;
      }
      reset();
    } catch {
      setError("Could not reach the database. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-xl gap-0 p-0">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-sm">Provision a new church</DialogTitle>
          <DialogDescription className="text-[11px]">
            Creates the tenant, their default roles, their WorkOS organization and the first admin
            invitation.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-1 border-b border-border px-5 py-2">
          {steps.map((label, index) => (
            <div key={label} className="flex items-center gap-1">
              <span
                className={`flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                  index === step
                    ? "text-foreground"
                    : index < step
                      ? "text-muted-foreground"
                      : "text-muted-foreground/60"
                }`}
              >
                {index < step ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : index === step ? (
                  <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                ) : (
                  <Circle className="h-3.5 w-3.5" />
                )}
                {label}
              </span>
              {index < steps.length - 1 && <span className="text-[10px] text-muted-foreground">/</span>}
            </div>
          ))}
        </div>

        <div className="max-h-[52vh] space-y-3 overflow-y-auto px-5 py-4">
          {step === 0 && (
            <>
              <Field label="Church name" id="church-name">
                <Input
                  id="church-name"
                  className="h-8 text-xs"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Grace Community Church"
                  autoFocus
                />
              </Field>
              <Field
                label="Slug"
                id="church-slug"
                hint={slug ? `Their free portal URL: ${churchSubdomainFor(slug)}` : "Lowercase letters, digits and dashes."}
              >
                <Input
                  id="church-slug"
                  className="h-8 font-mono text-xs"
                  value={form.slug}
                  onChange={(e) => set("slug", e.target.value)}
                  placeholder="grace"
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Legal name" id="church-legal" hint="Optional.">
                  <Input
                    id="church-legal"
                    className="h-8 text-xs"
                    value={form.legalName}
                    onChange={(e) => set("legalName", e.target.value)}
                    placeholder="Grace Community Church Inc."
                  />
                </Field>
                <Field label="Country / region" id="church-country">
                  <Input
                    id="church-country"
                    className="h-8 text-xs"
                    value={form.country}
                    onChange={(e) => set("country", e.target.value)}
                  />
                </Field>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <Field label="Admin name" id="admin-name">
                <Input
                  id="admin-name"
                  className="h-8 text-xs"
                  value={form.adminName}
                  onChange={(e) => set("adminName", e.target.value)}
                  placeholder="Ptr. Juan Dela Cruz"
                  autoFocus
                />
              </Field>
              <Field label="Admin email" id="admin-email" hint="WorkOS emails the invitation to this address.">
                <Input
                  id="admin-email"
                  type="email"
                  className="h-8 text-xs"
                  value={form.adminEmail}
                  onChange={(e) => set("adminEmail", e.target.value)}
                  placeholder="juan@gracechurch.ph"
                />
              </Field>
              <Field label="Seat / title" id="admin-title">
                <select
                  id="admin-title"
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  value={form.adminTitle}
                  onChange={(e) => set("adminTitle", e.target.value)}
                >
                  {["Senior Pastor", "Church Administrator", "Tenant Owner"].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                Also created automatically: the roles {defaultChurchRoles.join(", ")}. No password is
                stored in Turso — the admin signs in through WorkOS.
              </p>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-[11px] text-muted-foreground">
                Modules included in this church&apos;s subscription.
              </p>
              <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
                {moduleCatalog.map((module) => (
                  <label
                    key={module.id}
                    className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-xs hover:bg-muted/40"
                  >
                    <span className="min-w-0 truncate">{module.name}</span>
                    <Switch
                      checked={form.modules.includes(module.id)}
                      onCheckedChange={() => toggleModule(module.id)}
                    />
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">
                {form.modules.length} of {moduleCatalog.length} modules enabled.
              </p>
            </>
          )}

          {error && <p className="text-[11px] text-destructive">{error}</p>}
        </div>

        <DialogFooter className="border-t border-border px-5 py-3">
          {step > 0 && (
            <Button variant="outline" size="sm" className="text-xs" onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
          )}
          {step < steps.length - 1 ? (
            <Button size="sm" className="text-xs" onClick={next}>
              Continue
            </Button>
          ) : (
            <Button size="sm" className="text-xs" onClick={submit} disabled={busy}>
              <Check className="mr-1 h-3.5 w-3.5" />
              {busy ? "Provisioning…" : "Provision church"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Links a second admin to a church that already exists. */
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
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) return setError("Enter a valid admin email.");
    setBusy(true);
    setError(null);
    const result = await onInvite(church.id, {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      title: form.title,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? "The invitation could not be sent.");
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
          <DialogTitle className="text-sm">Invite an admin</DialogTitle>
          <DialogDescription className="text-[11px]">
            {church?.name} — WorkOS sends the invitation; Turso only stores the pointer.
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
          </Field>
          {error && <p className="text-[11px] text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" className="text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" className="text-xs" onClick={invite} disabled={busy}>
            {busy ? "Sending…" : "Send WorkOS invitation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Placeholder rail for a brand-new platform — one real action, honest copy. */
export function NoChurches({
  onCreate,
}: {
  onCreate: () => void;
}) {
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
