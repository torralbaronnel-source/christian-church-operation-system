import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Globe,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  CopyButton,
  EmptyState,
  Field,
  MetaPill,
  Mono,
  PageHeader,
  Panel,
  RowAction,
  Stat,
  StatusPill,
} from "@/components/dev/dev-ui";
import { TenantLifecyclePanel } from "@/components/dev/TenantLifecyclePanel";
import { ClearSearch, InviteAdminDialog, NoChurches } from "@/components/dev/ProvisionWizard";
import {
  AdminEditorDialog,
  AdminPasswordDialog,
  type AdminSaveInput,
} from "@/components/dev/AdminEditor";
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  brandingFor,
  churchForHostname,
  defaultChurchRoles,
  domainsFor,
  statusTotals,
  subdomainFor,
  type ChurchAdminRecord,
  type ChurchPatch,
  type ChurchRecord,
  type ServiceTime,
} from "@/lib/church-directory";
import { edgeTargetDefault, platformDomain } from "@/lib/platform-domain";
import {
  PLATFORM_WORKER_CODE,
  cleanDomainInput,
  computeDnsGuidance,
  dnsProviders,
  looksLikeHostname,
  platformSetupSteps,
  platformWorkerCode,
  type DnsProvider,
} from "@/lib/domain-guidance";
import { filterChurches, statusCounts, type DevStatusFilter, type DevSearch } from "@/lib/dev-search";
import { moduleCatalog } from "@/lib/roles-directory";
import { formatAdminCount, adminStatusTone } from "@/lib/admin-view";
import {
  adminBoardTotals,
  adminLoginSummary,
  adminStatusLabel,
  groupAdminLogins,
  lockSeatRefusal,
  removeSeatRefusal,
  seatCountLabel,
  seatIsLocked,
  type AdminSourceRow,
} from "@/lib/admin-directory";
import {
  asDnsStatus,
  asSslStatus,
  dnsStatusLabel,
  domainStateFor,
  domainSteps,
  httpsVerdict,
  nextStepFor,
  sslStatusLabel,
  statusTone,
  type DomainMode,
  type HttpsProbe,
} from "@/lib/domain-status";
import { checkChurchDomainFn, domainReportFn, uploadBrandImageFn } from "@/lib/churches.functions";

function ImageUpload({ kind, label, disabled, onUploaded }: { kind: "logo" | "favicon"; label: string; disabled?: boolean; onUploaded: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `upload-${kind}`;
  return (
    <div className="space-y-1">
      <input
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/x-icon"
        className="hidden"
        disabled={disabled || busy}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          setError(null);
          try {
            const dataBase64 = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
              reader.onerror = () => reject(new Error("Could not read that file."));
              reader.readAsDataURL(file);
            });
            const result = await uploadBrandImageFn({ data: { fileName: file.name, contentType: file.type || "image/png", dataBase64, kind } });
            onUploaded(result.url);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Upload failed.");
          } finally {
            setBusy(false);
          }
        }}
      />
      <label
        htmlFor={inputId}
        className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted ${disabled || busy ? "pointer-events-none opacity-50" : ""}`}
      >
        {busy ? "Uploading…" : `Upload ${label}`}
      </label>
      {error ? <p className="text-[10px] text-destructive">{error}</p> : null}
    </div>
  );
}

type UpdateChurch = (id: string, changes: ChurchPatch) => void;
type InviteAdmin = (
  churchId: string,
  admin: { fullName: string; email: string; title: string },
) => Promise<{ ok: boolean; error?: string }>;
type EditAdmin = (
  churchId: string,
  adminId: string,
  input: AdminSaveInput,
) => Promise<{ ok: boolean; error?: string }>;
type SetAdminPassword = (
  churchId: string,
  adminId: string,
  password: string,
) => Promise<{ ok: boolean; error?: string }>;
type SyncAdmins = (churchId: string) => Promise<{ ok: boolean; error?: string }>;

const numberFormat = new Intl.NumberFormat("en-US");

/* ------------------------------------------------------------------ overview */

export function OverviewSection({
  churches,
  onSection,
  onSelect,
  onCreate,
  readOnly = false,
}: {
  churches: ChurchRecord[];
  onSection: (section: string) => void;
  onSelect: (churchId: string) => void;
  onCreate: () => void;
  readOnly?: boolean;
}) {
  const totals = statusTotals(churches);
  const pending = churches.filter((c) => c.status === "pending");
  const noDomain = churches.filter((c) => !c.customDomain);
  const noAdmin = churches.filter((c) => c.admins === 0);
  const recent = [...churches].slice(-5).reverse();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Platform overview"
        description="Every church tenant, their admins and what they have provisioned — the platform side of CCOS."
        actions={
          <Button size="sm" className="text-xs" onClick={onCreate} disabled={readOnly}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Create New Church
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Active churches" value={numberFormat.format(totals.active)} icon={Building2} hint={`${totals.total} tenants in total`} />
        <Stat label="Provisioned admins" value={numberFormat.format(totals.admins)} icon={ShieldCheck} hint="WorkOS users with a seat" />
        <Stat label="Members" value={numberFormat.format(totals.members)} icon={Users} hint="Across every tenant" />
        <Stat
          label="Need attention"
          value={numberFormat.format(pending.length + noAdmin.length)}
          icon={Clock}
          hint={`${pending.length} pending · ${noAdmin.length} without an admin`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Panel
          title="Recent tenants"
          description="Newest first. Click a row to open their settings."
          actions={
            <RowAction onClick={() => onSection("churches")}>
              All churches <ArrowRight className="ml-1 h-3 w-3" />
            </RowAction>
          }
          padded={false}
        >
          {recent.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Nothing provisioned yet"
              text="Create the first church and it will show up here with its portal URL."
            />
          ) : (
            <ul className="divide-y divide-border">
              {recent.map((church) => (
                <li key={church.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(church.id)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40"
                  >
                    <ChurchAvatar church={church} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">{church.name}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {subdomainFor(church)}
                      </span>
                    </span>
                    <span className="hidden text-[10px] text-muted-foreground sm:block">
                      {formatAdminCount(church.admins)}
                    </span>
                    <StatusPill status={church.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel title="Setup checklist" description="What still needs doing on the platform.">
            <ul className="space-y-2">
              <ChecklistRow
                done={noAdmin.length === 0}
                text={
                  noAdmin.length === 0
                    ? "Every church has at least one admin"
                    : `${noAdmin.length} church${noAdmin.length === 1 ? "" : "es"} without an admin`
                }
              />
              <ChecklistRow
                done={noDomain.length === 0}
                text={
                  noDomain.length === 0
                    ? "Every church has a custom domain"
                    : `${noDomain.length} still on the free subdomain only`
                }
              />
              <ChecklistRow done={pending.length === 0} text={`${pending.length} church waiting to go live`} />
            </ul>
          </Panel>

          <Panel title="Module adoption" description="How many churches enabled each module.">
            <ModuleAdoption churches={churches} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function ChecklistRow({ done, text }: { done: boolean; text: string }) {
  return (
    <li className="flex items-start gap-2 text-[11px]">
      {done ? (
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
      ) : (
        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
      )}
      <span className={done ? "text-muted-foreground" : "text-foreground"}>{text}</span>
    </li>
  );
}

function ModuleAdoption({ churches }: { churches: ChurchRecord[] }) {
  const rows = moduleCatalog.map((module) => ({
    ...module,
    count: churches.filter((c) => c.enabledModules.includes(module.id)).length,
  }));
  const max = Math.max(1, churches.length);

  return (
    <ul className="space-y-1.5">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-2 text-[11px]">
          <span className="w-28 shrink-0 truncate text-muted-foreground">{row.name}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-brand"
              style={{ width: `${(row.count / max) * 100}%` }}
            />
          </span>
          <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

function ChurchAvatar({ church }: { church: ChurchRecord }) {
  return (
    <span
      className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white"
      style={{ backgroundColor: church.primaryColor || DEFAULT_PRIMARY_COLOR }}
      aria-hidden
    >
      {church.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/* ------------------------------------------------------------------- churches */

const filterLabels: Record<DevStatusFilter, string> = {
  all: "All",
  active: "Active",
  pending: "Pending",
  suspended: "Suspended",
};

export function ChurchesSection({
  churches,
  search,
  onSearch,
  onStatus,
  onOpen,
  onCreate,
  readOnly = false,
}: {
  churches: ChurchRecord[];
  search: DevSearch;
  onSearch: (patch: Partial<DevSearch>) => void;
  onStatus: (status: DevStatusFilter) => void;
  onOpen: (churchId: string) => void;
  onCreate: () => void;
  readOnly?: boolean;
}) {
  const counts = statusCounts(churches);
  const rows = filterChurches(churches, search.q, search.status);

  if (churches.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Churches" description="Tenants provisioned on this platform." />
        <fieldset disabled={readOnly}><NoChurches onCreate={onCreate} /></fieldset>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Churches"
        description="Every tenant on CCOS with its ID, portal URL, admins and status."
        actions={
          <Button size="sm" className="text-xs" onClick={onCreate} disabled={readOnly}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Create New Church
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(filterLabels) as DevStatusFilter[]).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => onStatus(status)}
            aria-pressed={search.status === status}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              search.status === status
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {filterLabels[status]}
            <span className={search.status === status ? "text-primary-foreground/70" : "text-muted-foreground"}>
              {counts[status]}
            </span>
          </button>
        ))}
        <span className="ml-auto text-[11px] text-muted-foreground">
          {rows.length} of {churches.length} shown
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No church matches"
            text={`Nothing matches “${search.q}” with this status filter.`}
            action={
              <ClearSearch
                onClear={() => onSearch({ q: "", status: "all" })}
              />
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Church</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Portal URL</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell">First admin</th>
                  <th className="px-3 py-2 font-medium text-right">Admins</th>
                  <th className="px-3 py-2 font-medium text-right">Modules</th>
                  <th className="px-3 py-2 font-medium" aria-label="Open" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((church) => (
                  <tr
                    key={church.id}
                    className="group transition-colors hover:bg-muted/30"
                  >
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpen(church.id)}
                        className="flex min-w-0 items-center gap-2 text-left"
                      >
                        <ChurchAvatar church={church} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium group-hover:underline">
                            {church.name}
                          </span>
                          <span className="block truncate font-mono text-[10px] text-muted-foreground">
                            {church.id}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill status={church.status} />
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {church.customDomain ?? subdomainFor(church)}
                        </span>
                        {church.customDomain && <MetaPill>custom</MetaPill>}
                      </span>
                    </td>
                    <td className="hidden px-3 py-2.5 lg:table-cell">
                      {church.adminName ? (
                        <>
                          <span className="block truncate">{church.adminName}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">
                            {church.adminTitle}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Not provisioned</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{church.admins}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums ${
                          church.enabledModules.length >= moduleCatalog.length
                            ? "bg-emerald-50 text-emerald-700"
                            : church.enabledModules.length >= 5
                              ? "bg-amber-50 text-amber-700"
                              : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {church.enabledModules.length}/{moduleCatalog.length} active
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <RowAction onClick={() => onOpen(church.id)}>
                        Manage
                      </RowAction>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- church detail */

/**
 * Right-hand settings pane for one church: identity, admins, domain and modules.
 * Changes save to Turso as you leave the field.
 */
export function ChurchDetail({
  church,
  onClose,
  onUpdate,
  onInvite,
  onEditAdmin,
  onSetAdminPassword,
  onSyncAdmins,
  onRefresh,
  readOnly = false,
}: {
  church: ChurchRecord | null;
  onClose: () => void;
  onUpdate: UpdateChurch;
  onInvite: InviteAdmin;
  onEditAdmin: EditAdmin;
  onSetAdminPassword: SetAdminPassword;
  onSyncAdmins: SyncAdmins;
  onRefresh?: (() => void) | undefined;
  readOnly?: boolean;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<ChurchAdminRecord | null>(null);
  const [passwordAdmin, setPasswordAdmin] = useState<ChurchAdminRecord | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [name, setName] = useState(church?.name ?? "");
  const [domain, setDomain] = useState(church?.customDomain ?? "");

  useEffect(() => {
    setName(church?.name ?? "");
    setDomain(church?.customDomain ?? "");
  }, [church?.id, church?.name, church?.customDomain]);

  if (!church) return null;
  const branding = brandingFor(church);

  async function invite(churchId: string, admin: { fullName: string; email: string; title: string }) {
    const result = await onInvite(churchId, admin);
    if (result.ok) setInviteOpen(false);
    return result;
  }

  async function syncAdmins() {
    if (!church) return;
    setSyncing(true);
    await onSyncAdmins(church.id);
    setSyncing(false);
  }

  return (
    <>
      <div className="fixed inset-0 z-40 flex justify-end">
        <div className="absolute inset-0 bg-foreground/20" onClick={onClose} aria-hidden />
        <aside className="relative flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-xl">
          <header className="flex items-start gap-2 border-b border-border px-4 py-3">
            <ChurchAvatar church={church} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-semibold">{church.name}</h2>
              <p className="truncate font-mono text-[10px] text-muted-foreground">{church.id}</p>
            </div>
            <StatusPill status={church.status} />
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              onClick={onClose}
              aria-label="Close church settings"
            >
              ×
            </Button>
          </header>

          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Identity
              </p>
              <Field label="Church name" id="detail-name">
                <Input
                  id="detail-name"
                  disabled={readOnly}
                  className="h-8 text-xs"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => name.trim() && name !== church.name && onUpdate(church.id, { name: name.trim() })}
                />
              </Field>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium">Slug</p>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                    {church.slug}
                    <CopyButton value={church.slug} />
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium">Portal URL</p>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                    <span className="truncate">{subdomainFor(church)}</span>
                    <CopyButton value={subdomainFor(church)} />
                  </p>
                </div>
              </div>
              {church.legalName && (
                <p className="text-[10px] text-muted-foreground">
                  {church.legalName}
                  {church.country ? ` · ${church.country}` : ""}
                </p>
              )}
            </section>

            <section className="space-y-2 border-t border-border pt-4">
              <PublicProfileFields church={church} readOnly={readOnly} onUpdate={onUpdate} />
            </section>

            <section className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Admins &amp; tenant owners
                </p>
                <span className="flex items-center gap-1">
                  <RowAction disabled={readOnly || syncing} onClick={() => void syncAdmins()}>
                    <UserCheck className="mr-0.5 h-3 w-3" /> {syncing ? "Syncing…" : "Enroll"}
                  </RowAction>
                  <RowAction disabled={readOnly} onClick={() => setInviteOpen(true)}>
                    <Plus className="mr-0.5 h-3 w-3" /> Invite
                  </RowAction>
                </span>
              </div>
              <ul className="space-y-1.5">
                {(church.adminInvites ?? []).map((admin) => (
                  <li key={admin.id} className="rounded-md border border-border px-2.5 py-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[11px] font-medium">
                          {admin.fullName ?? admin.email}
                        </span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {admin.email}
                          {admin.phone ? ` · ${admin.phone}` : ""}
                        </span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {admin.title ?? "Church Administrator"} ·{" "}
                          {admin.workosUserId ? "identity linked" : "no identity yet"}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] capitalize ${adminStatusTone(admin.status)}`}
                      >
                        {admin.status}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {admin.memberNo ? (
                        <MetaPill>{admin.memberNo}</MetaPill>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                          <AlertTriangle className="h-2.5 w-2.5" /> Not on the roll
                        </span>
                      )}
                      <RowAction
                        disabled={readOnly}
                        onClick={() => setEditingAdmin(admin)}
                      >
                        <Pencil className="mr-0.5 h-3 w-3" /> Edit
                      </RowAction>
                      <RowAction
                        disabled={readOnly}
                        onClick={() => setPasswordAdmin(admin)}
                      >
                        <KeyRound className="mr-0.5 h-3 w-3" /> Password
                      </RowAction>
                    </div>
                  </li>
                ))}
                {(church.adminInvites ?? []).length === 0 && (
                  <li className="text-[11px] text-muted-foreground">
                    No admin yet — invite the person who will run this church.
                  </li>
                )}
              </ul>
              <p className="text-[10px] text-muted-foreground">
                Default roles: {defaultChurchRoles.join(", ")}
              </p>
            </section>

            <section className="space-y-2 border-t border-border pt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Domain
              </p>
              <Field label="Custom domain" id="detail-domain" hint="Leave blank to stay on the free subdomain.">
                <Input
                  id="detail-domain"
                  disabled={readOnly}
                  className="h-8 font-mono text-xs"
                  value={domain}
                  placeholder="portal.gracechurch.ph"
                  onChange={(e) => setDomain(e.target.value)}
                  onBlur={() =>
                    domain.trim() !== (church.customDomain ?? "") &&
                    onUpdate(church.id, { customDomain: domain.trim() || null })
                  }
                />
              </Field>
              <ul className="space-y-1">
                {domainsFor(church).map((item) => (
                  <li key={item} className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <Globe className="h-3 w-3" />
                    <span className="truncate font-mono">{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Modules
                </p>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                  {church.enabledModules.length}/{moduleCatalog.length} active
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <RowAction
                  disabled={readOnly}
                  onClick={() =>
                    onUpdate(church.id, { enabledModules: moduleCatalog.map((m) => m.id) })
                  }
                >
                  Enable all modules
                </RowAction>
                <RowAction
                  disabled={readOnly}
                  onClick={() =>
                    onUpdate(church.id, {
                      enabledModules: ["dashboard", "membership", "events", "attendance", "ministries"],
                    })
                  }
                >
                  Core modules only
                </RowAction>
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
                {moduleCatalog.map((module) => (
                  <label
                    key={module.id}
                    className="flex cursor-pointer items-center justify-between gap-3 px-2.5 py-1.5 text-[11px] hover:bg-muted/40"
                  >
                    <span className="truncate">{module.name}</span>
                    <Switch
                      disabled={readOnly}
                      checked={church.enabledModules.includes(module.id)}
                      onCheckedChange={() =>
                        onUpdate(church.id, {
                          enabledModules: church.enabledModules.includes(module.id)
                            ? church.enabledModules.filter((m) => m !== module.id)
                            : [...church.enabledModules, module.id],
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </section>

            <section className="space-y-2 border-t border-border pt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Branding
              </p>
              <div className="flex items-center gap-2 rounded-md border border-border p-2">
                <span
                  className="h-6 w-6 shrink-0 rounded"
                  style={{ backgroundColor: branding.primaryColor }}
                  aria-hidden
                />
                <span
                  className="h-6 w-6 shrink-0 rounded"
                  style={{ backgroundColor: branding.accentColor }}
                  aria-hidden
                />
                <span className="truncate text-[11px] text-muted-foreground">
                  {branding.portalTitle}
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Colours and logo are set in the Branding section.
              </p>
            </section>
            <TenantLifecyclePanel
              church={church}
              readOnly={readOnly}
              onChanged={() => onRefresh?.()}
            />
          </div>

          <footer className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              disabled={readOnly}
              onClick={() =>
                onUpdate(church.id, {
                  status: church.status === "active" ? "suspended" : "active",
                })
              }
            >
              {church.status === "active" ? "Suspend church" : "Activate church"}
            </Button>
            <Button variant="ghost" size="sm" className="text-xs" onClick={onClose}>
              Close
            </Button>
          </footer>
        </aside>
      </div>

      <InviteAdminDialog church={inviteOpen ? church : null} onClose={() => setInviteOpen(false)} onInvite={invite} />

      {/* One dialog at a time: the editor and the password override both act on
          a single admin, and both refresh the pane when they succeed. */}
      <AdminEditorDialog
        church={church}
        admin={editingAdmin}
        onClose={() => {
          setEditingAdmin(null);
          onRefresh?.();
        }}
        onSave={(adminId, input) => onEditAdmin(church.id, adminId, input)}
      />

      <AdminPasswordDialog
        church={church}
        admin={passwordAdmin}
        onClose={() => {
          setPasswordAdmin(null);
          onRefresh?.();
        }}
        onSet={(adminId, password) => onSetAdminPassword(church.id, adminId, password)}
      />
    </>
  );
}

/**
 * The public part of a church: what a visitor with no account sees on the
 * church's own address before signing in. Every field here is published on
 * purpose, so nothing private is ever offered in this section.
 */
function PublicProfileFields({
  church,
  readOnly,
  onUpdate,
}: {
  church: ChurchRecord;
  readOnly: boolean;
  onUpdate: UpdateChurch;
}) {
  const [welcome, setWelcome] = useState(church.welcomeMessage ?? "");
  const [address, setAddress] = useState(church.campusAddress ?? "");
  const [phone, setPhone] = useState(church.contactPhone ?? "");
  const [giving, setGiving] = useState(church.givingUrl ?? "");
  const [times, setTimes] = useState<ServiceTime[]>(church.serviceTimes ?? []);

  useEffect(() => {
    setWelcome(church.welcomeMessage ?? "");
    setAddress(church.campusAddress ?? "");
    setPhone(church.contactPhone ?? "");
    setGiving(church.givingUrl ?? "");
    setTimes(church.serviceTimes ?? []);
  }, [church.id, church.welcomeMessage, church.campusAddress, church.contactPhone, church.givingUrl, church.serviceTimes]);

  // A row is only written once both halves hold something, so a half-typed
  // service time never reaches the public page.
  const cleaned = (rows: ServiceTime[]) =>
    rows.map((row) => ({ label: row.label.trim(), time: row.time.trim() })).filter((row) => row.label && row.time);

  return (
    <>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Public welcome page
      </p>
      <p className="text-[10px] text-muted-foreground">
        Shown to anyone who opens {subdomainFor(church)} while signed out.
      </p>

      <div>
        <p className="text-[11px] font-medium">Welcome message</p>
        <Textarea
          className="mt-1 min-h-16 text-xs"
          rows={3}
          disabled={readOnly}
          placeholder="A short welcome for first-time visitors."
          value={welcome}
          onChange={(e) => setWelcome(e.target.value)}
          onBlur={() => {
            if (welcome.trim() !== (church.welcomeMessage ?? "")) {
              void onUpdate(church.id, { welcomeMessage: welcome.trim() || null });
            }
          }}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-medium">Service times</p>
          <RowAction disabled={readOnly} onClick={() => setTimes((prev) => [...prev, { label: "", time: "" }])}>
            <Plus className="mr-0.5 h-3 w-3" /> Add
          </RowAction>
        </div>
        {times.length === 0 && (
          <p className="text-[10px] text-muted-foreground">No service times published yet.</p>
        )}
        {times.map((entry, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <Input
              className="h-7 flex-1 text-xs"
              disabled={readOnly}
              placeholder="Sunday Celebration"
              value={entry.label}
              onChange={(e) => setTimes((prev) => prev.map((item, i) => (i === index ? { ...item, label: e.target.value } : item)))}
              onBlur={() => void onUpdate(church.id, { serviceTimes: cleaned(times) })}
            />
            <Input
              className="h-7 w-24 text-xs"
              disabled={readOnly}
              placeholder="10:00 AM"
              value={entry.time}
              onChange={(e) => setTimes((prev) => prev.map((item, i) => (i === index ? { ...item, time: e.target.value } : item)))}
              onBlur={() => void onUpdate(church.id, { serviceTimes: cleaned(times) })}
            />
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              disabled={readOnly}
              aria-label="Remove this service time"
              onClick={() => {
                const next = times.filter((_, i) => i !== index);
                setTimes(next);
                void onUpdate(church.id, { serviceTimes: cleaned(next) });
              }}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        ))}
      </div>

      <div>
        <p className="text-[11px] font-medium">Campus address</p>
        <Textarea
          className="mt-1 min-h-16 text-xs"
          rows={3}
          disabled={readOnly}
          placeholder="Where the church meets."
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onBlur={() => {
            if (address.trim() !== (church.campusAddress ?? "")) {
              void onUpdate(church.id, { campusAddress: address.trim() || null });
            }
          }}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Contact phone" id="detail-phone">
          <Input
            id="detail-phone"
            className="h-8 text-xs"
            disabled={readOnly}
            placeholder="+63 917 123 4567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => {
              if (phone.trim() !== (church.contactPhone ?? "")) {
                void onUpdate(church.id, { contactPhone: phone.trim() || null });
              }
            }}
          />
        </Field>
        <Field label="Giving link" id="detail-giving">
          <Input
            id="detail-giving"
            className="h-8 text-xs"
            disabled={readOnly}
            placeholder="https://..."
            value={giving}
            onChange={(e) => setGiving(e.target.value)}
            onBlur={() => {
              if (giving.trim() !== (church.givingUrl ?? "")) {
                void onUpdate(church.id, { givingUrl: giving.trim() || null });
              }
            }}
          />
        </Field>
      </div>
    </>
  );
}

/* --------------------------------------------------------------------- admins */

export function AdminsSection({
  churches,
  search,
  onOpen,
  onEdit,
  onResetPassword,
  onRemove,
  onLock,
  onLink,
  readOnly = false,
}: {
  churches: ChurchRecord[];
  search: DevSearch;
  onOpen: (churchId: string) => void;
  onEdit: (
    churchId: string,
    adminId: string,
    input: AdminSaveInput,
  ) => Promise<{ ok: boolean; error?: string }>;
  onResetPassword: (churchId: string, adminId: string) => Promise<{ ok: boolean; error?: string }>;
  onRemove: (churchId: string, adminId: string) => Promise<{ ok: boolean; error?: string }>;
  /** Lock or unlock this one seat. The login itself is untouched. */
  onLock: (churchId: string, adminId: string, locked: boolean) => Promise<{ ok: boolean; error?: string }>;
  onLink: (
    churchId: string,
    adminId: string,
    workosUserId: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  readOnly?: boolean;
}) {
  // One row per address, because the address IS the login. Two seats in two
  // churches used to print as two identical rows with no explanation, which read
  // like a bug instead of one person who runs both churches.
  const sourceRows = useMemo<AdminSourceRow[]>(
    () =>
      churches.flatMap((church) =>
        (church.adminInvites ?? []).map((admin) => ({
          churchId: church.id,
          churchName: church.name,
          admin: {
            id: admin.id,
            email: admin.email,
            fullName: admin.fullName ?? undefined,
            phone: admin.phone ?? undefined,
            avatarUrl: admin.avatarUrl ?? undefined,
            title: admin.title ?? undefined,
            status: admin.status,
            memberNo: admin.memberNo ?? undefined,
            workosUserId: admin.workosUserId ?? undefined,
          },
        })),
      ),
    [churches],
  );
  const churchById = useMemo(
    () => new Map(churches.map((church) => [church.id, church])),
    [churches],
  );
  const logins = useMemo(() => groupAdminLogins(sourceRows), [sourceRows]);
  const totals = useMemo(() => adminBoardTotals(logins), [logins]);
  const needle = search.q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!needle) return logins;
    return logins.filter((login) =>
      `${login.fullName} ${login.email} ${login.seats.map((seat) => seat.churchName).join(" ")}`
        .toLowerCase()
        .includes(needle),
    );
  }, [logins, needle]);

  const [openLogin, setOpenLogin] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ church: ChurchRecord; admin: ChurchAdminRecord } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState<string | null>(null);

  /** Run one seat action, then name the refusal instead of staying silent. */
  async function runSeat(key: string, action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(key);
    setBoardNotice(null);
    try {
      const result = await action();
      if (!result.ok) setBoardNotice(result.error ?? "That did not go through.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Admins"
        description="One row per sign-in, not one per church. A person who runs three churches is one login with three seats, and the same password opens all of them."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Logins" value={totals.logins} icon={UsersRound} hint="Distinct sign-ins" />
        <Stat label="Seats" value={totals.seats} icon={ShieldCheck} hint="Church admin rows" />
        <Stat label="Shared" value={totals.shared} icon={Building2} hint="Open 2+ churches" />
        <Stat
          label="Need attention"
          value={totals.duplicates + totals.unlinked + totals.offRoll}
          icon={AlertTriangle}
          hint="Duplicate, unlinked or off-roll"
        />
      </div>

      {boardNotice && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          {boardNotice}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {shown.length === 0 ? (
          <EmptyState
            icon={UsersRound}
            title={needle ? "No admin matches that" : "No admins provisioned"}
            text={
              needle
                ? "Clear the search to see every login again."
                : "Create a church and give it a first admin. A password is set and mailed, and that same login can then run another church without a second account."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((login) => {
              const open = openLogin === login.email;
              const seatKey = login.email || login.fullName;
              return (
                <li key={seatKey}>
                  <div className="flex flex-wrap items-start gap-3 px-3 py-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold uppercase text-muted-foreground">
                      {initialsOf(login.fullName || login.email)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium">{login.fullName}</span>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${adminStatusTone(login.status)}`}
                        >
                          {adminStatusLabel(login.status)}
                        </span>
                        {login.health === "duplicate" && (
                          <MetaPill>
                            <AlertTriangle className="mr-1 h-3 w-3" /> 2 accounts
                          </MetaPill>
                        )}
                        {login.health === "unlinked" && <MetaPill>No login yet</MetaPill>}
                        {login.health === "off-roll" && <MetaPill>Off the roll</MetaPill>}
                      </div>
                      <p className="truncate font-mono text-[10px] text-muted-foreground">
                        {login.email || "no address"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">{adminLoginSummary(login)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenLogin(open ? null : login.email)}
                      aria-expanded={open}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-[11px] font-medium hover:bg-muted/60"
                    >
                      {seatCountLabel(login.seats.length)}
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`}
                      />
                    </button>
                  </div>

                  {open && (
                    <ul className="divide-y divide-border border-t border-border bg-muted/20">
                      {login.seats.map((seat) => {
                        const refusal = removeSeatRefusal(sourceRows, seat.adminId);
                        const lockRefusal = lockSeatRefusal(sourceRows, seat.adminId);
                        const locked = seatIsLocked(seat.status);
                        const church = churchById.get(seat.churchId) ?? null;
                        const adminRecord =
                          church?.adminInvites?.find((entry) => entry.id === seat.adminId) ?? null;
                        return (
                          <li
                            key={seat.adminId}
                            className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:pl-14"
                          >
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => onOpen(seat.churchId)}
                                className="truncate text-xs font-medium hover:underline"
                              >
                                {seat.churchName}
                              </button>
                              <p className="text-[10px] text-muted-foreground">
                                {seat.title}
                                {seat.memberNo ? ` · ${seat.memberNo}` : " · not on the roll"}
                                {seat.workosUserId ? " · login linked" : " · no login"}
                              </p>
                            </div>
                            <RowAction disabled={readOnly} onClick={() => onOpen(seat.churchId)}>
                              <ExternalLink className="mr-0.5 h-3 w-3" /> Open
                            </RowAction>
                            <RowAction
                              disabled={readOnly || !church || !adminRecord}
                              onClick={() => {
                                if (!church || !adminRecord) return;
                                setEditor({ church, admin: adminRecord });
                              }}
                            >
                              <Pencil className="mr-0.5 h-3 w-3" /> Edit
                            </RowAction>
                            <RowAction
                              disabled={readOnly || busy === `reset:${seat.adminId}`}
                              onClick={() =>
                                void runSeat(`reset:${seat.adminId}`, () =>
                                  onResetPassword(seat.churchId, seat.adminId),
                                )
                              }
                            >
                              <KeyRound className="mr-0.5 h-3 w-3" /> New password
                            </RowAction>
                            {login.identities.length > 1 && login.identities[0] && (
                              <RowAction
                                disabled={readOnly || busy === `link:${seat.adminId}`}
                                onClick={() =>
                                  void runSeat(`link:${seat.adminId}`, () =>
                                    onLink(seat.churchId, seat.adminId, login.identities[0]!),
                                  )
                                }
                              >
                                <ShieldCheck className="mr-0.5 h-3 w-3" /> Use one login
                              </RowAction>
                            )}
                            <RowAction
                              disabled={readOnly || busy === `lock:${seat.adminId}` || (!locked && lockRefusal !== null)}
                              onClick={() =>
                                void runSeat(`lock:${seat.adminId}`, () =>
                                  onLock(seat.churchId, seat.adminId, !locked),
                                )
                              }
                            >
                              {locked ? "Unlock" : "Lock"}
                            </RowAction>
                            <RowAction
                              disabled={readOnly || busy === `remove:${seat.adminId}` || refusal !== null}
                              onClick={() =>
                                void runSeat(`remove:${seat.adminId}`, () =>
                                  onRemove(seat.churchId, seat.adminId),
                                )
                              }
                            >
                              <Trash2 className="mr-0.5 h-3 w-3" /> Remove
                            </RowAction>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editor && (
        <AdminEditorDialog
          church={editor.church}
          admin={editor.admin}
          onClose={() => setEditor(null)}
          onSave={(adminId, input) => onEdit(editor.church.id, adminId, input)}
        />
      )}
    </div>
  );
}

/** Two letters for the avatar, so the board reads at a glance. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/* -------------------------------------------------------------------- domains */

export function DomainsSection({
  churches,
  selectedId,
  onSelect,
  onUpdate,
  readOnly = false,
}: {
  churches: ChurchRecord[];
  selectedId: string;
  onSelect: (churchId: string) => void;
  onUpdate: UpdateChurch;
  readOnly?: boolean;
}) {
  const church = churches.find((c) => c.id === selectedId) ?? churches[0];
  const [domain, setDomain] = useState(church?.customDomain ?? "");
  const [host, setHost] = useState("");
  const [provider, setProvider] = useState<DnsProvider>("cloudflare");
  const [report, setReport] = useState<{
    mode: DomainMode;
    edgeTarget: string;
    found: string | null;
    https: HttpsProbe | null;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [reportTick, setReportTick] = useState(0);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  // The id alone is enough: details of another church never re-trigger the probe.
  const churchId = church?.id;

  useEffect(() => {
    setDomain(church?.customDomain ?? "");
  }, [church?.id, church?.customDomain]);

  useEffect(() => {
    setHost(typeof window === "undefined" ? "" : window.location.hostname);
  }, []);

  // Live provider/DNS/SSL answer for this church — refreshed on switch and on demand.
  useEffect(() => {
    if (!churchId) return;
    let live = true;
    domainReportFn({ data: { id: churchId } })
      .then(
        (next) =>
          live &&
          next &&
          setReport({
            mode: next.mode,
            edgeTarget: next.edgeTarget,
            found: next.found,
            https: next.https ?? null,
          }),
      )
      .catch(() => live && setReport(null));
    return () => {
      live = false;
    };
  }, [churchId, church?.dnsStatus, church?.sslStatus, reportTick]);

  if (!church) {
    return (
      <div className="space-y-4">
        <PageHeader title="Domains & DNS" description="Subdomains and custom domains per church." />
        <EmptyState icon={Globe} title="No churches yet" text="Provision a church and its portal URL appears here." />
      </div>
    );
  }

  const edgeTarget = report?.edgeTarget ?? edgeTargetDefault();
  const state = domainStateFor(church, report?.mode ?? "manual");
  const detected = churchForHostname(churches, host);

  // The values the church's DNS provider expects, for the chosen provider tab.
  const typed = looksLikeHostname(domain) ? domain : church.customDomain;
  const guidance = computeDnsGuidance(typed, provider, platformDomain());
  const portalUrl = `https://${subdomainFor(church)}`;
  // Deep link straight into the church's own sign-in page, and use the verified
  // custom domain when the church has one so the browser never bounces between hosts.
  const portalHost =
    church.customDomain?.trim() && church.dnsStatus === "verified"
      ? church.customDomain.trim()
      : subdomainFor(church);
  const loginUrl = `https://${portalHost}/login`;
  const domainInvalid = domain.trim() !== "" && !looksLikeHostname(domain);

  const subject = church;

  async function recheck() {
    setChecking(true);
    try {
      const result = await checkChurchDomainFn({ data: { id: subject.id } });
      onUpdate(subject.id, {});
      setReportTick((n) => n + 1);
      if (!result.ok) setCheckError(result.error);
      else setCheckError(null);
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Domains & DNS"
        description="Each church keeps its free subdomain and can publish DNS records to point its own domain at CCOS."
      />
      <ChurchChips churches={churches} selectedId={church.id} onSelect={onSelect} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Free subdomain" description="Automatic from the slug — always active.">
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2">
            <Globe className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="truncate font-mono text-[11px]">{portalUrl}</span>
            <span className="ml-auto flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                Active & routing automatically
              </span>
              <CopyButton value={portalUrl} />
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a
              href={loginUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted"
            >
              <ExternalLink className="h-3 w-3" /> Open church login
            </a>
            <span className="text-[10px] text-muted-foreground">
              Opens {portalHost} and should stay on that address.
            </span>
          </div>
          <ul className="mt-3 space-y-1 text-[11px] text-muted-foreground">
            <li>No DNS record and no certificate upload: CCOS serves this address itself.</li>
            <li>Host detection matches this subdomain to {church.name}.</li>
            <li>The DNS steps below are only for the church's own domain.</li>
          </ul>
        </Panel>

        <Panel title="Custom domain" description="The church's own hostname: one DNS record, then HTTPS is automatic.">
          <Field
            label="Domain"
            id="domains-custom"
            hint="Just the hostname. https://, slashes and spaces are removed as you type."
          >
            <Input
              id="domains-custom"
                  disabled={readOnly}
              className="h-8 font-mono text-xs"
              value={domain}
              placeholder="portal.gracechurch.ph"
              onChange={(e) => setDomain(cleanDomainInput(e.target.value))}
              onBlur={() => {
                const cleaned = cleanDomainInput(domain);
                setDomain(cleaned);
                if (cleaned !== (church.customDomain ?? "")) {
                  onUpdate(church.id, { customDomain: cleaned || null });
                }
              }}
            />
          </Field>
          {domainInvalid && (
            <p className="mt-1 text-[10px] text-destructive">
              That is not a full domain yet. It needs a dot, like portal.gracechurch.ph.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
            <StatusDot ok={state.dnsStatus === "verified"} />
            <span className="text-muted-foreground">{dnsStatusLabel(state.dnsStatus)}</span>
            <span className="text-muted-foreground">·</span>
            <StatusDot ok={state.sslStatus === "active"} />
            <span className="text-muted-foreground">{sslStatusLabel(state.sslStatus)}</span>
          </div>
        </Panel>
      </div>

      <Panel
        title="Automatic setup"
        description={
          report?.mode === "cloudflare-saas"
            ? "The platform creates the hostname at the edge and issues the certificate itself."
            : "Manual mode: the church publishes one record and the console reports what the internet says."
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {domainSteps(state).map((step) => (
            <span
              key={step.key}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] ${
                step.done ? statusTone("verified") : statusTone("unconfigured")
              }`}
            >
              {step.done ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
              {step.label}
            </span>
          ))}
          <span className="inline-flex rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
            {report?.mode === "cloudflare-saas" ? "cloudflare for saas" : "manual"}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto h-7 text-[11px]"
            disabled={readOnly || !church.customDomain || checking}
            onClick={recheck}
          >
            {checking ? "Checking…" : "Re-check DNS & SSL"}
          </Button>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">{nextStepFor(state)}</p>
        {checkError && <p className="mt-1 text-[11px] text-destructive">{checkError}</p>}
        {report && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            {httpsVerdict(report.https)}
          </p>
        )}
        {state.hostname && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            Looking for a CNAME to <span className="font-mono text-foreground">{edgeTarget}</span>
            {report?.found ? (
              <>
                {" — whois says "}
                <span className="font-mono text-foreground">{report.found}</span>
              </>
            ) : (
              " — nothing published yet"
            )}
          </p>
        )}
      </Panel>

      <Panel
        title="DNS record for the church's own domain"
        description="Pick the panel where the church's domain lives. Only one record is ever needed."
        padded={false}
      >
        <Tabs value={provider} onValueChange={(next) => setProvider(next as DnsProvider)}>
          <div className="border-b border-border px-4 pt-3">
            <TabsList className="h-auto flex-wrap gap-1 bg-transparent p-0">
              {dnsProviders.map((entry) => (
                <TabsTrigger
                  key={entry.key}
                  value={entry.key}
                  className="h-7 rounded-md border border-border px-2.5 text-[11px] data-[state=active]:bg-accent"
                >
                  {entry.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          {dnsProviders.map((entry) => (
            <TabsContent key={entry.key} value={entry.key} className="mt-0">
              {guidance ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-xs">
                      <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2 font-medium">Field</th>
                          <th className="px-4 py-2 font-medium">Value</th>
                          <th className="px-4 py-2 font-medium" aria-label="Copy" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {guidance.rows.map((row) => (
                          <tr key={row.label} className={row.important ? "bg-amber-50/60" : undefined}>
                            <td className="w-40 px-4 py-2 text-[11px] font-medium text-foreground">
                              {row.label}
                            </td>
                            <td className="px-4 py-2">
                              <span className="font-mono text-[11px]">{row.value}</span>
                              {row.hint && (
                                <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                  {row.hint}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-right">
                              <CopyButton value={row.value} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {guidance.apexNote && (
                    <p className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
                      {guidance.apexNote}
                    </p>
                  )}
                  {entry.key === "cloudflare" && (
                    <p className="flex items-start gap-1.5 border-t border-border bg-amber-50/60 px-4 py-2 text-[10px] text-amber-900">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      <span>
                        Keep this record on <strong>DNS Only (grey cloud)</strong>. An orange-cloud record
                        points at the app host and Cloudflare answers with Error 1000.
                      </span>
                    </p>
                  )}
                </>
              ) : (
                <p className="px-4 py-6 text-center text-[11px] text-muted-foreground">
                  Save the church's own domain above and the exact values appear here.
                </p>
              )}
            </TabsContent>
          ))}
        </Tabs>
        <p className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
          The name is the prefix only (<span className="font-mono">{guidance?.host ?? "portal"}</span>) —
          never the whole domain, or the provider appends it again and the record becomes
          portal.gracechurch.ph.gracechurch.ph.
        </p>
      </Panel>

      <Panel
        title="One-time platform setup (developer only)"
        description="Done once for the whole platform, not per church. Every slug subdomain then works automatically."
        padded={false}
        actions={
          <button
            type="button"
            onClick={() => setSetupOpen((open) => !open)}
            aria-expanded={setupOpen}
            className="inline-flex h-6 items-center gap-1 rounded border border-border bg-background px-1.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown className={`h-3 w-3 transition-transform ${setupOpen ? "rotate-180" : ""}`} />
            {setupOpen ? "Hide" : "Show"}
          </button>
        }
      >
        {setupOpen && (
          <div className="divide-y divide-border">
            <ol className="space-y-2 px-4 py-3 text-[11px]">
              {platformSetupSteps(platformDomain()).map((step, index) => (
                <li key={step.title} className="flex gap-2">
                  <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-border bg-muted/50 text-[10px] font-medium text-muted-foreground">
                    {index + 1}
                  </span>
                  <span>
                    <span className="font-medium text-foreground">{step.title}.</span>{" "}
                    <span className="text-muted-foreground">{step.detail}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div>
              <div className="flex items-center justify-between gap-2 px-4 py-2">
                <span className="text-[11px] font-medium">Worker script</span>
                <CopyButton value={platformWorkerCode(platformDomain())} label="Copy script" />
              </div>
              <pre className="max-h-64 overflow-auto border-t border-border bg-muted/30 px-4 py-3 font-mono text-[10px] leading-relaxed text-muted-foreground">
                {platformWorkerCode(platformDomain())}
              </pre>
            </div>
            <p className="px-4 py-2 text-[10px] text-muted-foreground">
              Nothing here is per church — a church admin never pastes code or touches Cloudflare.
              Their free subdomain is already live.
            </p>
          </div>
        )}
      </Panel>

      <Panel title="Host detection" description="How CCOS picks the tenant from the browser address.">
        <div className="space-y-1 text-[11px]">
          <p className="text-muted-foreground">
            This page: <span className="font-mono text-foreground">{host || "server render"}</span>
          </p>
          <p className="text-muted-foreground">
            Resolves to:{" "}
            <span className="font-medium text-foreground">
              {detected ? detected.name : "no church (platform console)"}
            </span>
          </p>
          <p className="text-[10px] text-muted-foreground">
            Try {subdomainFor(church)} on a live deployment to see it resolve automatically.
          </p>
        </div>
      </Panel>
    </div>
  );
}

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-muted-foreground/50"}`}
      aria-hidden
    />
  );
}

function ChurchChips({
  churches,
  selectedId,
  onSelect,
}: {
  churches: ChurchRecord[];
  selectedId: string;
  onSelect: (churchId: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {churches.map((church) => (
        <button
          key={church.id}
          type="button"
          onClick={() => onSelect(church.id)}
          aria-pressed={church.id === selectedId}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
            church.id === selectedId
              ? "border-primary bg-accent text-accent-foreground"
              : "border-border bg-card text-muted-foreground hover:text-foreground"
          }`}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: church.primaryColor }}
            aria-hidden
          />
          <span className="max-w-[12rem] truncate">{church.name}</span>
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------- themes */

export function ThemesSection({
  churches,
  selectedId,
  onSelect,
  onUpdate,
  readOnly = false,
}: {
  churches: ChurchRecord[];
  selectedId: string;
  onSelect: (churchId: string) => void;
  onUpdate: UpdateChurch;
  readOnly?: boolean;
}) {
  const church = churches.find((c) => c.id === selectedId) ?? churches[0];
  const [logo, setLogo] = useState(church?.logoUrl ?? "");
  const [favicon, setFavicon] = useState(church?.faviconUrl ?? "");

  useEffect(() => {
    setLogo(church?.logoUrl ?? "");
    setFavicon(church?.faviconUrl ?? "");
  }, [church?.id, church?.logoUrl, church?.faviconUrl]);

  if (!church) {
    return (
      <div className="space-y-4">
        <PageHeader title="Branding" description="White-label each church portal." />
        <EmptyState icon={Sparkles} title="No churches yet" text="Provision a church to brand its portal." />
      </div>
    );
  }

  const branding = brandingFor(church);
  const save = (field: "logoUrl" | "faviconUrl", value: string) => {
    const current = field === "logoUrl" ? (church.logoUrl ?? "") : (church.faviconUrl ?? "");
    if (value.trim() !== current) onUpdate(church.id, { [field]: value.trim() || null });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Branding"
        description="Remove CCOS from the church's portal: their name, their logo, their colours."
      />
      <ChurchChips churches={churches} selectedId={church.id} onSelect={onSelect} />

      <Tabs defaultValue="identity">
        <TabsList className="h-8 bg-muted/50">
          <TabsTrigger value="identity" className="text-[11px]">
            Identity
          </TabsTrigger>
          <TabsTrigger value="colors" className="text-[11px]">
            Colours
          </TabsTrigger>
          <TabsTrigger value="preview" className="text-[11px]">
            Preview
          </TabsTrigger>
        </TabsList>

        <TabsContent value="identity" className="mt-3">
          <Panel title="Logo & favicon" description="Used in the portal header and the browser tab.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Logo URL" id="theme-logo" hint="A square PNG or SVG works best.">
                <Input
                  id="theme-logo"
                  disabled={readOnly}
                  className="h-8 text-xs"
                  value={logo}
                  placeholder="https://…/grace-logo.png"
                  onChange={(e) => setLogo(e.target.value)}
                  onBlur={() => save("logoUrl", logo)}
                />
                <ImageUpload
                  kind="logo"
                  label="logo"
                  disabled={readOnly}
                  onUploaded={(url) => {
                    setLogo(url);
                    onUpdate(church.id, { logoUrl: url });
                  }}
                />
              </Field>
              <Field label="Favicon URL" id="theme-favicon" hint="Shown in the browser tab and app icon.">
                <Input
                  id="theme-favicon"
                  disabled={readOnly}
                  className="h-8 text-xs"
                  value={favicon}
                  placeholder="https://…/grace-icon.png"
                  onChange={(e) => setFavicon(e.target.value)}
                  onBlur={() => save("faviconUrl", favicon)}
                />
                <ImageUpload
                  kind="favicon"
                  label="favicon"
                  disabled={readOnly}
                  onUploaded={(url) => {
                    setFavicon(url);
                    onUpdate(church.id, { faviconUrl: url });
                  }}
                />
              </Field>
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-md border border-border p-2">
              {branding.faviconUrl ? (
                <img src={branding.faviconUrl} alt="" className="h-7 w-7 rounded-sm object-cover" />
              ) : (
                <span className="grid h-7 w-7 place-items-center rounded-sm bg-muted text-[10px] text-muted-foreground">
                  16
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium">
                  {branding.faviconUrl ? "Favicon set" : "No favicon yet"}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">
                  Portal title: {branding.portalTitle} — CCOS branding is removed.
                </p>
              </div>
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="colors" className="mt-3">
          <Panel title="Brand colours" description="Primary fills the header, accent highlights the active item.">
            <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
              <ColorField
                id="theme-primary"
                label="Primary brand colour"
                value={church.primaryColor || DEFAULT_PRIMARY_COLOR}
                fallback={DEFAULT_PRIMARY_COLOR}
                onChange={(value) => onUpdate(church.id, { primaryColor: value })}
              />
              <ColorField
                id="theme-accent"
                label="Accent colour"
                value={church.accentColor || DEFAULT_ACCENT_COLOR}
                fallback={DEFAULT_ACCENT_COLOR}
                onChange={(value) => onUpdate(church.id, { accentColor: value })}
              />
            </fieldset>
            <div className="mt-4 flex flex-wrap gap-2">
              {(
                [
                  ["#172B4D", "#315EAB"],
                  ["#1F2937", "#0EA5E9"],
                  ["#3B1D5E", "#A855F7"],
                  ["#0F3B2E", "#15803D"],
                  ["#4A1D1D", "#DC2626"],
                ] as [string, string][]
              ).map(([primary, accent]) => (
                <button
                  key={`${primary}-${accent}`}
                  disabled={readOnly}
                  type="button"
                  onClick={() =>
                    onUpdate(church.id, { primaryColor: primary, accentColor: accent })
                  }
                  className="flex items-center gap-1 rounded-md border border-border p-1 text-[10px] text-muted-foreground hover:text-foreground"
                  aria-label={`Apply ${primary} and ${accent}`}
                >
                  <span className="h-3.5 w-3.5 rounded-sm" style={{ backgroundColor: primary }} aria-hidden />
                  <span className="h-3.5 w-3.5 rounded-sm" style={{ backgroundColor: accent }} aria-hidden />
                  Preset
                </button>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="preview" className="mt-3">
          <Panel title="Live preview" description="Exactly what this church sees — no CCOS branding.">
            <BrandPreview church={church} />
            <p className="mt-2 text-[10px] text-muted-foreground">
              Preview only — the live app shell still uses the platform theme until host detection
              loads church branding.
            </p>
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ColorField({
  id,
  label,
  value,
  fallback,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} id={id}>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          className="h-8 w-10 cursor-pointer rounded border border-border bg-background"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="font-mono text-[11px] text-muted-foreground">{value}</span>
        {value !== fallback && (
          <RowAction onClick={() => onChange(fallback)}>Reset</RowAction>
        )}
      </div>
    </Field>
  );
}

function BrandPreview({ church }: { church: ChurchRecord }) {
  const branding = brandingFor(church);
  return (
    <div className="overflow-hidden rounded-md border border-border">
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
        {branding.faviconUrl && <img src={branding.faviconUrl} alt="" className="ml-auto h-3.5 w-3.5 rounded-sm" />}
      </div>
      <div className="flex">
        <div className="w-28 shrink-0 space-y-1 border-r border-border p-2">
          {["Dashboard", "Members", "Events", "Finance", "Pastoral Care"].map((label, index) => (
            <p
              key={label}
              className={`truncate rounded px-1.5 py-0.5 text-[10px] ${index === 0 ? "font-medium text-white" : "text-muted-foreground"}`}
              style={index === 0 ? { backgroundColor: branding.accentColor } : undefined}
            >
              {label}
            </p>
          ))}
        </div>
        <div className="flex-1 space-y-1.5 p-2">
          <div className="h-2 w-1/3 rounded bg-muted" />
          <div className="h-6 w-full rounded" style={{ backgroundColor: `${branding.accentColor}22` }} />
          <div className="h-2 w-1/2 rounded bg-muted" />
          <div className="flex gap-1.5 pt-1">
            <span className="h-8 flex-1 rounded border border-border" />
            <span className="h-8 flex-1 rounded border border-border" />
            <span className="h-8 flex-1 rounded border border-border" />
          </div>
        </div>
      </div>
    </div>
  );
}
