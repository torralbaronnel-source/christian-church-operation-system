import { useEffect, useState } from "react";
import { Lock, LockOpen, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChurchRecord } from "@/lib/church-directory";
import { Input } from "@/components/ui/input";
import { Field, MetaPill, Panel } from "@/components/dev/dev-ui";
import {
  auditSummary,
  consoleThemeOptions,
  densityOptions,
  masterPresets,
  watermarkPolicyOptions,
  type AdminConsoleTheme,
  type AdminDensity,
  type BrandAudit,
  type PlatformBranding,
  type WatermarkPolicy,
} from "@/features/platform-branding/platform-branding-directory";
import {
  applyPresetFn,
  auditAllChurchesFn,
  purgeBrandAssetsFn,
  readPlatformBrandingFn,
  savePlatformBrandingFn,
  setBrandingLockFn,
  uploadPlatformAssetFn,
  type PlatformBrandingPayload,
} from "@/features/platform-branding/platform-branding.functions";

// The console's branding cockpit.
//
// Four jobs in one screen: the platform's own identity, the master presets that
// can be pushed onto tenants, the accessibility audit across every church, and
// the edge-cache purge for uploaded assets. Every write goes through the
// `ccos-api` worker, where platform staff access is decided.

type Tab = "platform" | "tenants" | "audit" | "cdn";

const tabs: { id: Tab; label: string }[] = [
  { id: "platform", label: "Platform identity" },
  { id: "tenants", label: "Tenant studio & overrides" },
  { id: "audit", label: "Global health audit" },
  { id: "cdn", label: "Asset & CDN hub" },
];

const logoFields: { key: keyof PlatformBranding; label: string; slot: string; hint: string }[] = [
  {
    key: "logoLightUrl",
    label: "Primary logo (light)",
    slot: "logo",
    hint: "About 4:1, SVG or PNG.",
  },
  {
    key: "logoDarkUrl",
    label: "Primary logo (dark)",
    slot: "logoDark",
    hint: "Used on dark backgrounds.",
  },
  {
    key: "logoIconUrl",
    label: "Square mark",
    slot: "logoIcon",
    hint: "1:1, for the collapsed sidebar.",
  },
  { key: "faviconUrl", label: "Browser tab icon", slot: "favicon", hint: "32px to 64px." },
  { key: "ogImageUrl", label: "Share image", slot: "og", hint: "1200×630 for link previews." },
];

export function DevBrandingStudio({
  churches,
  readOnly,
}: {
  churches: Pick<
    ChurchRecord,
    "id" | "name" | "slug" | "logoUrl" | "primaryColor" | "accentColor"
  >[];
  readOnly: boolean;
}) {
  const [tab, setTab] = useState<Tab>("platform");
  const [payload, setPayload] = useState<PlatformBrandingPayload | null>(null);
  const [draft, setDraft] = useState<PlatformBranding | null>(null);
  const [audits, setAudits] = useState<BrandAudit[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    readPlatformBrandingFn()
      .then((result) => {
        if (!live) return;
        setPayload(result);
        setDraft(result.branding);
      })
      .catch(
        (cause: unknown) =>
          live &&
          setError(
            cause instanceof Error ? cause.message : "Could not load the platform settings.",
          ),
      );
    auditAllChurchesFn()
      .then((result) => live && setAudits(result.results))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  function patch(patchValue: Partial<PlatformBranding>) {
    setDraft((current) => (current ? { ...current, ...patchValue } : current));
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await savePlatformBrandingFn({ data: draft });
      setPayload(result);
      setDraft(result.branding);
      setNotice("Platform identity saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the platform settings.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshAudit() {
    setBusy(true);
    try {
      const result = await auditAllChurchesFn();
      setAudits(result.results);
      setNotice(
        `Audited ${result.results.length} church${result.results.length === 1 ? "" : "es"}.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not run the audit.");
    } finally {
      setBusy(false);
    }
  }

  async function pushPreset(presetId: string) {
    if (!selected) {
      setError("Pick a church first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await applyPresetFn({ data: { churchIds: [selected], presetId } });
      setNotice(
        `Applied ${result.preset} to ${result.applied} church${result.applied === 1 ? "" : "es"}.`,
      );
      await refreshAudit();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not apply the preset.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleLock(churchId: string, locked: boolean) {
    setBusy(true);
    setError(null);
    try {
      const result = await setBrandingLockFn({ data: { churchId, locked } });
      setNotice(result.locked ? "Branding locked for that church." : "Branding unlocked.");
      await refreshAudit();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change the lock.");
    } finally {
      setBusy(false);
    }
  }

  async function purge() {
    if (!selected) {
      setError("Pick a church first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await purgeBrandAssetsFn({ data: { churchIds: [selected] } });
      setNotice(
        `Purged ${result.purged} asset${result.purged === 1 ? "" : "s"} from the edge cache.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not purge the cache.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(slot: string, key: keyof PlatformBranding, file: File) {
    setBusy(true);
    setError(null);
    try {
      const dataBase64 = await readAsBase64(file);
      const result = await uploadPlatformAssetFn({
        data: { slot, fileName: file.name, contentType: file.type, dataBase64 },
      });
      patch({ [key]: result.url } as Partial<PlatformBranding>);
      setNotice("Image uploaded. Press Save to keep the new address.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload that file.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !draft) {
    return <p className="rounded-md border border-border bg-card px-3 py-2 text-[11px]">{error}</p>;
  }
  if (!draft) {
    return <p className="text-xs text-muted-foreground">Loading the platform identity…</p>;
  }

  const summary = payload?.summary ?? auditSummary(audits);

  return (
    <div className="space-y-4">
      {(notice || error) && (
        <p
          role={error ? "alert" : undefined}
          className={`rounded-md border px-3 py-2 text-[11px] ${error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-border bg-card"}`}
        >
          {error ?? notice}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={tab === item.id ? "default" : "outline"}
            className="h-7 text-[11px]"
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {tab === "platform" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
          <Panel
            title="Master platform identity"
            description="The SaaS name, addresses and watermark policy every church inherits."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Platform name" id="pb-name">
                <Input
                  id="pb-name"
                  value={draft.platformName}
                  onChange={(e) => patch({ platformName: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Company name" id="pb-company">
                <Input
                  id="pb-company"
                  value={draft.companyName ?? ""}
                  onChange={(e) => patch({ companyName: e.target.value || null })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Tagline" id="pb-tagline" hint="Shown on the platform marketing page.">
                <Input
                  id="pb-tagline"
                  value={draft.tagline ?? ""}
                  onChange={(e) => patch({ tagline: e.target.value || null })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Support email" id="pb-support">
                <Input
                  id="pb-support"
                  type="email"
                  value={draft.supportEmail ?? ""}
                  onChange={(e) => patch({ supportEmail: e.target.value || null })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Public address" id="pb-url" hint="Where the platform itself lives.">
                <Input
                  id="pb-url"
                  value={draft.publicUrl ?? ""}
                  onChange={(e) => patch({ publicUrl: e.target.value || null })}
                  disabled={readOnly}
                />
              </Field>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-[11px] font-semibold">Logos and icons</p>
              {logoFields.map((field) => (
                <div
                  key={field.slot}
                  className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <Field label={field.label} id={`pb-${field.slot}`} hint={field.hint}>
                    <Input
                      id={`pb-${field.slot}`}
                      value={String(draft[field.key] ?? "")}
                      onChange={(e) =>
                        patch({ [field.key]: e.target.value || null } as Partial<PlatformBranding>)
                      }
                      disabled={readOnly}
                    />
                  </Field>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] hover:bg-muted">
                    <Upload className="h-3 w-3" />
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={readOnly || busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void upload(field.slot, field.key, file);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-medium">Watermark policy</p>
                <div className="mt-1 space-y-1.5">
                  {watermarkPolicyOptions.map((option) => (
                    <label key={option.value} className="flex items-start gap-2 text-[11px]">
                      <input
                        type="radio"
                        name="pb-watermark"
                        checked={draft.watermarkPolicy === option.value}
                        onChange={() => patch({ watermarkPolicy: option.value as WatermarkPolicy })}
                        disabled={readOnly}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium">{option.label}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {option.text}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                <Field label="Watermark text" id="pb-wm-text">
                  <Input
                    id="pb-wm-text"
                    value={draft.watermarkCustomText ?? ""}
                    onChange={(e) => patch({ watermarkCustomText: e.target.value || null })}
                    disabled={readOnly}
                  />
                </Field>
                <Field label="Console theme" id="pb-theme">
                  <select
                    id="pb-theme"
                    value={draft.adminConsoleTheme}
                    onChange={(e) =>
                      patch({ adminConsoleTheme: e.target.value as AdminConsoleTheme })
                    }
                    disabled={readOnly}
                    className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    {consoleThemeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Console density" id="pb-density">
                  <select
                    id="pb-density"
                    value={draft.adminDensity}
                    onChange={(e) => patch({ adminDensity: e.target.value as AdminDensity })}
                    disabled={readOnly}
                    className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    {densityOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => void save()}
                disabled={readOnly || busy}
              >
                {busy ? "Saving…" : "Save platform identity"}
              </Button>
              <p className="text-[10px] text-muted-foreground">
                Stored in Turso, so it survives a reload and other devices.
              </p>
            </div>
          </Panel>

          <Panel title="Live preview" description="How your platform presents itself.">
            <div className="rounded-md border border-border bg-background p-3">
              {draft.logoLightUrl ? (
                <img src={draft.logoLightUrl} alt="" className="mb-2 h-8 w-auto object-contain" />
              ) : (
                <span className="mb-2 grid h-8 w-8 place-items-center rounded bg-muted text-[10px] font-semibold">
                  CC
                </span>
              )}
              <p className="text-sm font-semibold">{draft.platformName}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {draft.tagline ?? "No tagline yet."}
              </p>
              <p className="mt-3 text-[10px] text-muted-foreground">
                {draft.watermarkPolicy === "forced_hidden"
                  ? "No watermark on any tenant."
                  : draft.watermarkPolicy === "forced_visible"
                    ? `Always shows “${draft.watermarkCustomText ?? "Powered by CCOS"}”.`
                    : "Each church decides whether to show the watermark."}
              </p>
            </div>
          </Panel>
        </div>
      )}

      {tab === "tenants" && (
        <Panel
          title="Tenant studio & overrides"
          description="Push a master preset onto a church, or lock the branding you set."
          actions={
            <MetaPill>
              {selected
                ? (churches.find((c) => c.id === selected)?.name ?? selected)
                : "No church chosen"}
            </MetaPill>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              aria-label="Choose a church"
              className="h-8 rounded-md border border-border bg-background px-2 text-[11px]"
            >
              <option value="">Choose a church…</option>
              {churches.map((church) => (
                <option key={church.id} value={church.id}>
                  {church.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px]"
              disabled={!selected || busy}
              onClick={() => {
                const church = churches.find((entry) => entry.id === selected);
                if (church)
                  void toggleLock(
                    church.id,
                    !(audits.find((a) => a.churchId === church.id)?.isLocked ?? false),
                  );
              }}
            >
              {audits.find((a) => a.churchId === selected)?.isLocked ? (
                <>
                  <LockOpen className="mr-1 h-3 w-3" />
                  Unlock branding
                </>
              ) : (
                <>
                  <Lock className="mr-1 h-3 w-3" />
                  Lock branding
                </>
              )}
            </Button>
          </div>

          <p className="mt-4 text-[11px] font-semibold">Apply a master preset</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {masterPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={!selected || busy || readOnly}
                onClick={() => void pushPreset(preset.id)}
                className="flex items-center gap-2 rounded-md border border-border bg-background p-2 text-left transition-colors hover:bg-muted disabled:opacity-50"
              >
                <span className="flex shrink-0 gap-1">
                  <span
                    className="h-6 w-3 rounded-sm"
                    style={{ background: preset.primary }}
                    aria-hidden
                  />
                  <span
                    className="h-6 w-3 rounded-sm"
                    style={{ background: preset.accent }}
                    aria-hidden
                  />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-medium">{preset.name}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {preset.text}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Panel>
      )}

      {tab === "audit" && (
        <Panel
          title="Global brand health"
          description="Every church scored out of 100 for contrast and asset completeness."
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px]"
              onClick={() => void refreshAudit()}
              disabled={busy}
            >
              <RefreshCw className="mr-1 h-3 w-3" />
              {busy ? "Auditing…" : "Re-run audit"}
            </Button>
          }
        >
          <div className="mb-3 grid gap-2 sm:grid-cols-4">
            <StatBox label="Churches" value={summary.total} />
            <StatBox label="Healthy" value={summary.passing} tone="good" />
            <StatBox label="Needs work" value={summary.failing} tone="bad" />
            <StatBox label="Average score" value={`${summary.averageScore}/100`} />
          </div>

          {audits.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No churches to audit yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="py-1.5 pr-3 font-medium">Church</th>
                    <th className="py-1.5 pr-3 font-medium">Score</th>
                    <th className="py-1.5 pr-3 font-medium">Contrast</th>
                    <th className="py-1.5 pr-3 font-medium">Issues</th>
                    <th className="py-1.5 font-medium">Brand</th>
                  </tr>
                </thead>
                <tbody>
                  {audits.map((audit) => (
                    <tr key={audit.churchId} className="border-b border-border/60 last:border-0">
                      <td className="py-1.5 pr-3">
                        <span className="font-medium">{audit.churchName}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {audit.slug}
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 tabular-nums">
                        <span className={audit.score >= 80 ? "text-emerald-700" : "text-rose-700"}>
                          {audit.score}/100
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 tabular-nums">
                        <span className={audit.isWcagPass ? "text-emerald-700" : "text-rose-700"}>
                          {audit.primaryContrast.toFixed(2)}:1
                        </span>
                      </td>
                      <td className="py-1.5 pr-3">
                        {audit.issues.length === 0 ? (
                          <span className="text-muted-foreground">None</span>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">
                            {audit.issues.join(" · ")}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="h-3 w-3 rounded-sm border border-border"
                            style={{ background: audit.primaryColor }}
                            aria-hidden
                          />
                          <span
                            className="h-3 w-3 rounded-sm border border-border"
                            style={{ background: audit.accentColor }}
                            aria-hidden
                          />
                          {audit.isLocked && (
                            <span className="text-[10px] text-muted-foreground">locked</span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "cdn" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Edge cache purge"
            description="Drop Cloudflare's copy of a church's brand images so the new file shows at once."
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                aria-label="Choose a church to purge"
                className="h-8 rounded-md border border-border bg-background px-2 text-[11px]"
              >
                <option value="">Choose a church…</option>
                {churches.map((church) => (
                  <option key={church.id} value={church.id}>
                    {church.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                onClick={() => void purge()}
                disabled={!selected || busy}
              >
                <Trash2 className="mr-1 h-3 w-3" />
                Purge assets
              </Button>
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">
              Only the images that church actually uploaded are sent to Cloudflare, so the purge
              stays cheap.
            </p>
          </Panel>

          <Panel
            title="Stored assets"
            description="What the chosen church has in the bucket today."
          >
            {(() => {
              const church = churches.find((entry) => entry.id === selected);
              if (!church)
                return (
                  <p className="text-[11px] text-muted-foreground">
                    Choose a church to see its assets.
                  </p>
                );
              return (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    {church.logoUrl ? (
                      <img src={church.logoUrl} alt="" className="h-8 w-auto object-contain" />
                    ) : (
                      <span className="grid h-8 w-8 place-items-center rounded bg-muted text-[10px]">
                        —
                      </span>
                    )}
                    <span className="text-[11px]">{church.name}</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {church.logoUrl ? "A logo is stored. " : "No logo yet. "}
                    Primary {church.primaryColor} · Accent {church.accentColor}
                  </p>
                </div>
              );
            })()}
          </Panel>
        </div>
      )}
    </div>
  );
}

function StatBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-md border border-border bg-background px-3 py-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p
        className={`mt-0.5 text-sm font-semibold tabular-nums ${tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-rose-700" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

/** A File read as base64: the upload endpoint carries the bytes in a JSON body. */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}
