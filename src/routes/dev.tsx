import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  Church as ChurchIcon,
  Globe,
  LayoutGrid,
  Lock,
  Palette,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  brandingFor,
  defaultChurchRoles,
  dnsRecordsFor,
  formatChurchId,
  normalizeSlug,
  sampleChurches,
  statusTotals,
  subdomainFor,
  type ChurchRecord,
  type ChurchStatus,
} from "@/lib/church-directory";
import { moduleCatalog } from "@/lib/roles-directory";
import { getDevAccess, unlockDevPortal } from "@/lib/dev-portal.functions";

const title = "Developer Portal — CCOS";
const desc =
  "Platform-level control panel: provision churches, map their domains and set their white-label branding.";

export const Route = createFileRoute("/dev")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DevPortal,
});

const statusStyles: Record<ChurchStatus, string> = {
  active: "bg-brand/10 text-brand",
  pending: "bg-accent text-accent-foreground",
  suspended: "bg-destructive/10 text-destructive",
};

function DevPortal() {
  const [access, setAccess] = useState<{ enforced: boolean } | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [churches, setChurches] = useState<ChurchRecord[]>(sampleChurches);

  useEffect(() => {
    let live = true;
    getDevAccess()
      .then((state) => live && setAccess(state))
      .catch(() => live && setAccess({ enforced: false }));
    return () => {
      live = false;
    };
  }, []);

  function updateChurch(id: string, changes: Partial<ChurchRecord>) {
    setChurches((list) => list.map((c) => (c.id === id ? { ...c, ...changes } : c)));
  }

  if (!access) {
    return (
      <PlatformFrame>
        <p className="text-xs text-muted-foreground">Checking portal access…</p>
      </PlatformFrame>
    );
  }

  if (access.enforced && !unlocked) {
    return (
      <PlatformFrame>
        <KeyGate onUnlock={() => setUnlocked(true)} />
      </PlatformFrame>
    );
  }

  return (
    <PlatformFrame>
      {!access.enforced && (
        <p className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-[11px] text-muted-foreground">
          <Lock className="h-3.5 w-3.5" />
          No key set, so the portal is open. Add <code className="font-mono">DEV_PORTAL_KEY</code> to lock it.
        </p>
      )}
      <Tabs defaultValue="churches">
        <TabsList>
          <TabsTrigger value="churches">
            <LayoutGrid className="mr-1.5 h-3.5 w-3.5" />Churches
          </TabsTrigger>
          <TabsTrigger value="domains">
            <Globe className="mr-1.5 h-3.5 w-3.5" />Domain &amp; DNS
          </TabsTrigger>
          <TabsTrigger value="theme">
            <Palette className="mr-1.5 h-3.5 w-3.5" />Theme Studio
          </TabsTrigger>
        </TabsList>
        <TabsContent value="churches" className="mt-4">
          <ChurchesTab
            churches={churches}
            onCreate={(record) => setChurches((list) => [...list, record])}
            onUpdate={updateChurch}
          />
        </TabsContent>
        <TabsContent value="domains" className="mt-4">
          <DomainsTab churches={churches} onUpdate={updateChurch} />
        </TabsContent>
        <TabsContent value="theme" className="mt-4">
          <ThemeTab churches={churches} onUpdate={updateChurch} />
        </TabsContent>
      </Tabs>
    </PlatformFrame>
  );
}

function PlatformFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold">
                Developer &amp; Super Admin Portal
              </span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                Platform level · CCOS
              </span>
            </span>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-[11px]">
            <Link to="/">
              <ArrowLeft className="mr-1 h-3.5 w-3.5" />Back to app
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 md:px-6 md:py-6">{children}</main>
    </div>
  );
}

function KeyGate({ onUnlock }: { onUnlock: () => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await unlockDevPortal({ data: { key } });
      if (result.ok) onUnlock();
      else setError("That key does not match.");
    } catch {
      setError("Could not check the key. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-16 max-w-sm rounded-lg border border-border bg-card p-6">
      <span className="grid h-9 w-9 place-items-center rounded-md bg-accent text-accent-foreground">
        <Lock className="h-4 w-4" />
      </span>
      <h1 className="mt-3 text-sm font-semibold">Portal key required</h1>
      <p className="mt-1 text-[11px] text-muted-foreground">
        This area sets up churches for the whole platform. Enter the developer key to continue.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-2">
        <Label htmlFor="dev-key" className="text-[11px]">
          Key
        </Label>
        <Input
          id="dev-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          className="h-8 text-xs"
        />
        {error && <p className="text-[11px] text-destructive">{error}</p>}
        <Button type="submit" size="sm" disabled={busy || !key} className="w-full text-xs">
          {busy ? "Checking…" : "Unlock"}
        </Button>
      </form>
    </div>
  );
}

function ChurchesTab({
  churches,
  onCreate,
  onUpdate,
}: {
  churches: ChurchRecord[];
  onCreate: (record: ChurchRecord) => void;
  onUpdate: (id: string, changes: Partial<ChurchRecord>) => void;
}) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const totals = statusTotals(churches);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Tenant overview</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Every church running on CCOS. Open a church to edit its domain, branding and modules.
          </p>
        </div>
        <Button size="sm" className="text-xs" onClick={() => setWizardOpen(true)}>
          <Plus className="mr-1 h-3.5 w-3.5" />Create New Church
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Active churches", value: totals.active, icon: ChurchIcon },
          { label: "Total churches", value: totals.total, icon: Building2 },
          { label: "Total members", value: totals.members.toLocaleString(), icon: Users },
          { label: "Total admins", value: totals.admins, icon: ShieldCheck },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Church</th>
              <th className="px-3 py-2 font-medium">Church ID</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Domain</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell">First admin</th>
              <th className="px-3 py-2 font-medium">Members</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {churches.map((church) => (
              <tr key={church.id} className="border-t border-border">
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white"
                      style={{ backgroundColor: church.primaryColor }}
                    >
                      {church.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{church.name}</span>
                      <span className="block text-[10px] text-muted-foreground">
                        {subdomainFor(church)}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5 font-mono text-[10px] text-muted-foreground">{church.id}</td>
                <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">
                  {church.customDomain ?? "—"}
                </td>
                <td className="hidden px-3 py-2.5 md:table-cell">
                  {church.adminName ? (
                    <>
                      <span className="block">{church.adminName}</span>
                      <span className="block text-[10px] text-muted-foreground">
                        {church.adminTitle}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Not provisioned</span>
                  )}
                </td>
                <td className="px-3 py-2.5 tabular-nums">{church.members.toLocaleString()}</td>
                <td className="px-3 py-2.5">
                  <Badge className={`${statusStyles[church.status]} text-[10px] capitalize`} variant="secondary">
                    {church.status}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-1 h-6 px-1.5 text-[10px] text-muted-foreground"
                    onClick={() =>
                      onUpdate(church.id, {
                        status: church.status === "active" ? "suspended" : "active",
                      })
                    }
                  >
                    {church.status === "active" ? "Suspend" : "Activate"}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <CreateChurchWizard
        open={wizardOpen}
        existing={churches}
        onClose={() => setWizardOpen(false)}
        onCreate={(record) => {
          onCreate(record);
          setWizardOpen(false);
        }}
      />
    </>
  );
}

const emptyWizard = {
  name: "",
  slug: "",
  legalName: "",
  country: "Philippines",
  adminName: "",
  adminEmail: "",
  adminTitle: "Senior Pastor",
  modules: moduleCatalog.map((m) => m.id) as string[],
};

function CreateChurchWizard({
  open,
  existing,
  onClose,
  onCreate,
}: {
  open: boolean;
  existing: ChurchRecord[];
  onClose: () => void;
  onCreate: (record: ChurchRecord) => void;
}) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(emptyWizard);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setStep(1);
    setForm(emptyWizard);
    setError(null);
  }

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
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
    if (step === 1) {
      if (!form.name.trim()) return setError("Church name is required.");
      const slug = normalizeSlug(form.slug || form.name);
      if (!slug) return setError("Slug is required.");
      if (existing.some((c) => c.slug === slug)) return setError("That slug is already used.");
      set("slug", slug);
    }
    if (step === 2) {
      if (!form.adminName.trim()) return setError("Admin name is required.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.adminEmail)) return setError("Enter a valid admin email.");
    }
    setError(null);
    setStep((s) => Math.min(3, s + 1));
  }

  function create() {
    const slug = normalizeSlug(form.slug || form.name);
    const sequence = existing.length + 1;
    const record: ChurchRecord = {
      id: formatChurchId(slug, sequence),
      name: form.name.trim(),
      slug,
      legalName: form.legalName.trim() || undefined,
      country: form.country.trim() || undefined,
      primaryColor: DEFAULT_PRIMARY_COLOR,
      accentColor: DEFAULT_ACCENT_COLOR,
      enabledModules: form.modules,
      status: "active",
      members: 0,
      admins: 1,
      adminName: form.adminName.trim(),
      adminEmail: form.adminEmail.trim(),
      adminTitle: form.adminTitle,
    };
    onCreate(record);
    reset();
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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Provision a new church</DialogTitle>
          <DialogDescription className="text-[11px]">
            Step {step} of 3 —{" "}
            {step === 1 ? "Church identity" : step === 2 ? "First admin setup" : "Module provisioning"}
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-3">
            <Field label="Church name" id="church-name">
              <Input
                id="church-name"
                className="h-8 text-xs"
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Grace Community Church"
              />
            </Field>
            <Field label="Slug" id="church-slug" hint={`Subdomain: <slug>.ccos.app`}>
              <Input
                id="church-slug"
                className="h-8 text-xs"
                value={form.slug}
                onChange={(e) => set("slug", e.target.value)}
                placeholder="grace"
              />
            </Field>
            <Field label="Legal name" id="church-legal">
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
        )}

        {step === 2 && (
          <div className="space-y-3">
            <Field label="Admin name" id="admin-name">
              <Input
                id="admin-name"
                className="h-8 text-xs"
                value={form.adminName}
                onChange={(e) => set("adminName", e.target.value)}
                placeholder="Ptr. Juan Dela Cruz"
              />
            </Field>
            <Field label="Admin email" id="admin-email">
              <Input
                id="admin-email"
                type="email"
                className="h-8 text-xs"
                value={form.adminEmail}
                onChange={(e) => set("adminEmail", e.target.value)}
                placeholder="juan@gracechurch.ph"
              />
            </Field>
            <Field label="Title" id="admin-title">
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
            <p className="rounded-md bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
              Also created automatically: roles {defaultChurchRoles.join(", ")}, and an invitation
              for this first admin.
            </p>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Modules included in this church&apos;s subscription.
            </p>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {moduleCatalog.map((module) => (
                <label
                  key={module.id}
                  className="flex items-center justify-between gap-3 rounded px-1.5 py-1 text-xs hover:bg-muted/50"
                >
                  <span>{module.name}</span>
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
          </div>
        )}

        {error && <p className="text-[11px] text-destructive">{error}</p>}

        <DialogFooter className="gap-2">
          {step > 1 && (
            <Button variant="outline" size="sm" className="text-xs" onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
          )}
          {step < 3 ? (
            <Button size="sm" className="text-xs" onClick={next}>
              Continue
            </Button>
          ) : (
            <Button size="sm" className="text-xs" onClick={create}>
              <Check className="mr-1 h-3.5 w-3.5" />Provision church
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DomainsTab({
  churches,
  onUpdate,
}: {
  churches: ChurchRecord[];
  onUpdate: (id: string, changes: Partial<ChurchRecord>) => void;
}) {
  const [selectedId, setSelectedId] = useState(churches[0]?.id ?? "");

  const selected = churches.find((c) => c.id === selectedId) ?? churches[0];
  if (!selected) {
    return <p className="text-xs text-muted-foreground">Create a church first.</p>;
  }
  const church = selected;
  const records = dnsRecordsFor(church);
  const branding = brandingFor(church);

  return (
    <>
      <h1 className="text-xl font-bold">Domain &amp; DNS</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        Each church keeps its free subdomain and can attach its own domain.
      </p>

      <ChurchPicker churches={churches} selectedId={church.id} onSelect={setSelectedId} />

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-semibold">Subdomain</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Automatic from the slug — always active.
          </p>
          <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2 py-1.5">
            <Globe className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="truncate font-mono text-[11px]">{subdomainFor(church)}</span>
            <Badge variant="secondary" className="ml-auto text-[10px]">active</Badge>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-semibold">Custom domain</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            The church&apos;s own domain, e.g. portal.gracechurch.ph
          </p>
          <div className="mt-2 flex gap-2">
            <Input
              className="h-8 text-xs"
              value={church.customDomain ?? ""}
              placeholder="portal.gracechurch.ph"
              onChange={(e) => onUpdate(church.id, { customDomain: e.target.value || undefined })}
            />
          </div>
          <Badge variant="secondary" className="mt-2 text-[10px]">
            {church.customDomain ? "Saved — not verified yet" : "not set"}
          </Badge>
        </div>
      </div>

      <div className="mt-3 overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <p className="text-xs font-semibold">DNS records to add</p>
          <span className="text-[10px] text-muted-foreground">Placeholder target — DNS not wired yet</span>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Host</th>
              <th className="px-3 py-2 font-medium">Target</th>
              <th className="px-3 py-2 font-medium">For</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr key={record.host} className="border-t border-border font-mono text-[11px]">
                <td className="px-3 py-2">{record.type}</td>
                <td className="px-3 py-2">{record.host}</td>
                <td className="px-3 py-2">{record.target}</td>
                <td className="px-3 py-2 font-sans text-muted-foreground">{record.purpose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 rounded-lg border border-border bg-card p-4">
        <p className="text-xs font-semibold">Host detection preview</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          On load the app reads <code className="font-mono">window.location.hostname</code> and picks
          the matching church&apos;s branding:
        </p>
        <ul className="mt-2 space-y-1 text-[11px]">
          {[subdomainFor(church), church.customDomain].filter(Boolean).map((domain) => (
            <li key={domain} className="flex items-center gap-2">
              <Check className="h-3 w-3 text-brand" />
              <span className="font-mono">{domain}</span>
              <span className="text-muted-foreground">→ {branding.portalTitle}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Resolved from this device: <span className="font-mono">{currentHostname()}</span>
        </p>
      </div>
    </>
  );
}

function ThemeTab({
  churches,
  onUpdate,
}: {
  churches: ChurchRecord[];
  onUpdate: (id: string, changes: Partial<ChurchRecord>) => void;
}) {
  const [selectedId, setSelectedId] = useState(churches[0]?.id ?? "");

  const selected = churches.find((c) => c.id === selectedId) ?? churches[0];
  if (!selected) {
    return <p className="text-xs text-muted-foreground">Create a church first.</p>;
  }
  const church = selected;
  const branding = brandingFor(church);

  return (
    <>
      <h1 className="text-xl font-bold">Theme Studio</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        White-label branding per church: their name and logo replace CCOS inside their portal.
      </p>

      <ChurchPicker churches={churches} selectedId={church.id} onSelect={setSelectedId} />

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <Field label="Portal title" id="theme-title" hint="Shown in the topbar and browser tab.">
            <Input
              id="theme-title"
              className="h-8 text-xs"
              value={church.name}
              onChange={(e) => onUpdate(church.id, { name: e.target.value })}
            />
          </Field>
          <Field label="Logo URL" id="theme-logo" hint="Uploads need storage (R2) — URL only for now.">
            <Input
              id="theme-logo"
              className="h-8 text-xs"
              value={church.logoUrl ?? ""}
              placeholder="https://…/logo.png"
              onChange={(e) => onUpdate(church.id, { logoUrl: e.target.value || undefined })}
            />
          </Field>
          <Field label="Favicon URL" id="theme-favicon" hint="Square image for the browser tab.">
            <Input
              id="theme-favicon"
              className="h-8 text-xs"
              value={church.faviconUrl ?? ""}
              placeholder="https://…/favicon.png"
              onChange={(e) => onUpdate(church.id, { faviconUrl: e.target.value || undefined })}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Primary color" id="theme-primary">
              <div className="flex items-center gap-2">
                <input
                  id="theme-primary"
                  type="color"
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-background"
                  value={church.primaryColor || DEFAULT_PRIMARY_COLOR}
                  onChange={(e) => onUpdate(church.id, { primaryColor: e.target.value })}
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  {church.primaryColor || DEFAULT_PRIMARY_COLOR}
                </span>
              </div>
            </Field>
            <Field label="Accent color" id="theme-accent">
              <div className="flex items-center gap-2">
                <input
                  id="theme-accent"
                  type="color"
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-background"
                  value={church.accentColor || DEFAULT_ACCENT_COLOR}
                  onChange={(e) => onUpdate(church.id, { accentColor: e.target.value })}
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  {church.accentColor || DEFAULT_ACCENT_COLOR}
                </span>
              </div>
            </Field>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-semibold">Live preview</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            What this church sees in their own portal — no CCOS branding.
          </p>
          <div className="mt-3 overflow-hidden rounded-md border border-border">
            <div
              className="flex items-center gap-2 px-3 py-2 text-white"
              style={{ backgroundColor: branding.primaryColor }}
            >
              {branding.logoUrl ? (
                <img src={branding.logoUrl} alt="" className="h-5 w-5 rounded object-cover" />
              ) : (
                <span className="grid h-5 w-5 place-items-center rounded bg-white/20 text-[10px] font-bold">
                  {branding.portalTitle.slice(0, 1)}
                </span>
              )}
              <span className="truncate text-[11px] font-semibold">{branding.portalTitle}</span>
              {branding.faviconUrl && (
                <img src={branding.faviconUrl} alt="" className="ml-auto h-3.5 w-3.5 rounded-sm" />
              )}
            </div>
            <div className="flex">
              <div className="w-24 shrink-0 space-y-1 border-r border-border p-2">
                {["Dashboard", "Members", "Events", "Finance"].map((label, index) => (
                  <p
                    key={label}
                    className="truncate rounded px-1.5 py-0.5 text-[10px]"
                    style={
                      index === 0
                        ? { backgroundColor: branding.accentColor, color: "#fff" }
                        : undefined
                    }
                  >
                    {label}
                  </p>
                ))}
              </div>
              <div className="flex-1 space-y-1.5 p-2">
                <div className="h-2 w-1/3 rounded bg-muted" />
                <div
                  className="h-5 w-full rounded"
                  style={{ backgroundColor: `${branding.accentColor}22` }}
                />
                <div className="h-2 w-1/2 rounded bg-muted" />
              </div>
            </div>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Preview only — the live app shell still uses the platform theme.
          </p>
        </div>
      </div>
    </>
  );
}

function ChurchPicker({
  churches,
  selectedId,
  onSelect,
}: {
  churches: ChurchRecord[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {churches.map((church) => (
        <Button
          key={church.id}
          variant={church.id === selectedId ? "secondary" : "outline"}
          size="sm"
          className="h-7 text-[11px]"
          onClick={() => onSelect(church.id)}
        >
          {church.name}
        </Button>
      ))}
    </div>
  );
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
    <div>
      <Label htmlFor={id} className="text-[11px]">
        {label}
      </Label>
      <div className="mt-1">{children}</div>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Reads the real hostname on the client, for the host-detection preview. */
function currentHostname(): string {
  if (typeof window === "undefined") return "server render";
  return window.location.hostname;
}
