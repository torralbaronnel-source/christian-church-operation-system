import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Check, Loader2, Lock, Upload } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-query";
import { contrastRatio, contrastVerdict, contrastingForeground } from "@/lib/color-contrast";
import { sidebarPalette } from "@/lib/church-theme";
import { DEFAULT_PLATFORM_DOMAIN } from "@/lib/platform-domain";
import { defaultTerminology, terminologyFields } from "@/lib/terminology";
import {
  brandPresets,
  logoSlotFields,
  radiusOptions,
  sidebarStyleOptions,
  starterBranding,
  type BrandingDraft,
  type BrandingRadius,
  type BrandingSidebarStyle,
  type ChurchBranding,
} from "./branding-directory";
import { getBrandingFn, saveBrandingFn, uploadBrandImageFn } from "./branding.functions";

type Tab = "assets" | "colors" | "styles" | "terms";

const tabs: { id: Tab; label: string }[] = [
  { id: "assets", label: "Assets" },
  { id: "colors", label: "Colours" },
  { id: "styles", label: "Styles" },
  { id: "terms", label: "Terms" },
];

const fieldClass =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

/**
 * Church Branding & Appearance.
 *
 * A church admin changes their own logo, colours, sidebar style and wording here.
 * The preview column repaints live from the draft, so nothing is saved blind, and
 * the contrast line says in plain words whether the chosen colours can be read.
 */
export function BrandingWorkspace() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const churchId = auth.authenticated ? auth.user.church.id : undefined;
  // Appearance is its own grant, so a media team can be trusted with branding
  // without full settings; `settings` stays as the fallback. A console sign-in
  // carries no church permissions and is treated as allowed, exactly as the
  // sidebar treats it.
  const canEdit =
    !auth.authenticated ||
    Boolean(auth.user.permissions["branding"]?.["write"] || auth.user.permissions["settings"]?.["write"]);
  const [tab, setTab] = useState<Tab>("assets");
  const [draft, setDraft] = useState<BrandingDraft | undefined>(undefined);
  const [saved, setSaved] = useState<ChurchBranding | undefined>(undefined);
  const [status, setStatus] = useState<"loading" | "ready" | "saving">("loading");
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState<string | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    getBrandingFn({ data: { ...(churchId ? { churchId } : {}) } })
      .then((row) => {
        if (!alive) return;
        setSaved(row);
        setDraft(toDraft(row));
        setStatus("ready");
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        setError(reason instanceof Error ? reason.message : "Could not load the branding.");
        setStatus("ready");
      });
    return () => {
      alive = false;
    };
  }, [churchId]);

  const patch = (changes: Partial<BrandingDraft>) => setDraft((current) => (current ? { ...current, ...changes } : current));

  async function save() {
    if (!draft) return;
    setStatus("saving");
    setError(undefined);
    setNotice(undefined);
    const result = await saveBrandingFn({ data: { ...(churchId ? { churchId } : {}), draft } });
    setStatus("ready");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaved(result.data);
    setDraft(toDraft(result.data));
    // The portal repaints from the signed-in response, so it has to be re-read after a
    // save; without this the new colours only appeared after a full page reload.
    await queryClient.invalidateQueries({ queryKey: ["auth-session"] });
    setNotice("Saved. Your church portal and welcome page now use these brand settings.");
  }

  async function upload(slot: string, file: File) {
    setUploading(slot);
    setError(undefined);
    setNotice(undefined);
    try {
      const base64 = await readAsBase64(file);
      const online = await uploadBrandImageFn({
        data: { ...(churchId ? { churchId } : {}), slot, fileName: file.name, contentType: file.type, dataBase64: base64 },
      });
      patch({ [slot]: online.url } as Partial<BrandingDraft>);
      setNotice(`Uploaded. Press Save brand changes to use it.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The upload failed.");
    } finally {
      setUploading(undefined);
    }
  }

  if (status === "loading" || !draft || !saved) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-10 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the church brand…
      </div>
    );
  }

  const previewName = draft.name || saved.name;
  const primaryForeground = contrastingForeground(draft.primaryColor);
  const accentForeground = contrastingForeground(draft.accentColor);
  const sidebar = sidebarPalette(draft.sidebarStyle, draft.primaryColor, draft.accentColor);

  return (
    <div className="space-y-4">
      <PageHeader title="Church branding" subtitle="Configure your church's logo, colours and portal appearance." />

      {!canEdit && (
        <div className="rounded-md border border-border bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
          Viewing in read-only mode. Changing your church's name, logos or appearance needs church branding or settings
          edit permission.
        </div>
      )}

      {error && <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">{error}</div>}
      {notice && (
        <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
          <Check className="h-3.5 w-3.5" /> {notice}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-lg border border-border bg-card">
          <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2">
            {tabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  tab === entry.id ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <fieldset disabled={!canEdit} className="m-0 min-w-0 space-y-3 border-0 px-4 py-3">
            {tab === "assets" && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="brand-name" className="text-[10px] font-medium uppercase text-muted-foreground">
                    Church name
                  </Label>
                  <Input
                    id="brand-name"
                    value={draft.name}
                    onChange={(event) => patch({ name: event.target.value })}
                    placeholder="Grace Community Church"
                    maxLength={100}
                    className={fieldClass}
                  />
                  <p className="text-[10px] text-muted-foreground">
                    The official name on the top bar, the welcome page and certificates.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="brand-slug" className="text-[10px] font-medium uppercase text-muted-foreground">
                    Church address (permanent)
                  </Label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Input
                      id="brand-slug"
                      value={saved.slug}
                      readOnly
                      disabled
                      className={`${fieldClass} min-w-0 flex-1 font-mono`}
                    />
                    <span className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-muted px-2 text-[10px] font-medium text-muted-foreground">
                      <Lock className="h-3 w-3" /> Locked
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Used for {saved.slug}.{DEFAULT_PLATFORM_DOMAIN}, QR check-in passes and keeping churches apart. Ask
                    platform support to change it.
                  </p>
                </div>
                {logoSlotFields.map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label htmlFor={`brand-${field.key}`} className="text-[10px] font-medium uppercase text-muted-foreground">
                      {field.label}
                    </Label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Input
                        id={`brand-${field.key}`}
                        value={(draft[field.key] as string | null) ?? ""}
                        onChange={(event) => patch({ [field.key]: event.target.value || null } as Partial<BrandingDraft>)}
                        placeholder="https://files.coss.life/branding/…"
                        className={`${fieldClass} min-w-0 flex-1`}
                      />
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted">
                        {uploading === field.key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                        Upload
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/x-icon"
                          className="hidden"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void upload(field.key, file);
                          }}
                          disabled={Boolean(uploading)}
                        />
                      </label>
                      {(draft[field.key] as string | null) && (
                        <button
                          type="button"
                          className="text-[10px] text-muted-foreground hover:underline"
                          onClick={() => patch({ [field.key]: null } as Partial<BrandingDraft>)}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground">{field.text}</p>
                  </div>
                ))}
                <div className="space-y-1">
                  <Label htmlFor="brand-tagline" className="text-[10px] font-medium uppercase text-muted-foreground">
                    Tagline
                  </Label>
                  <Input
                    id="brand-tagline"
                    value={draft.tagline ?? ""}
                    onChange={(event) => patch({ tagline: event.target.value || null })}
                    placeholder="A church empowered by grace"
                    maxLength={120}
                    className={fieldClass}
                  />
                </div>
              </>
            )}

            {tab === "colors" && (
              <>
                <ColorField
                  id="brand-primary"
                  label="Primary colour"
                  value={draft.primaryColor}
                  onChange={(value) => patch({ primaryColor: value })}
                />
                <ColorField
                  id="brand-accent"
                  label="Accent colour"
                  value={draft.accentColor}
                  onChange={(value) => patch({ accentColor: value })}
                />
                <div className="space-y-1">
                  <p className="text-[10px] font-medium uppercase text-muted-foreground">One-click palettes</p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {brandPresets.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => patch({ primaryColor: preset.primary, accentColor: preset.accent })}
                        className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-left hover:bg-muted"
                      >
                        <span className="flex shrink-0">
                          <span className="h-4 w-4 rounded-l-sm" style={{ backgroundColor: preset.primary }} />
                          <span className="h-4 w-4 rounded-r-sm" style={{ backgroundColor: preset.accent }} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] font-medium">{preset.name}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">{preset.text}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === "styles" && (
              <>
                <div className="space-y-1">
                  <p className="text-[10px] font-medium uppercase text-muted-foreground">Sidebar surface</p>
                  <div className="space-y-1.5">
                    {sidebarStyleOptions.map((option) => (
                      <label
                        key={option.value}
                        className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 hover:bg-muted/40"
                      >
                        <input
                          type="radio"
                          name="brand-sidebar"
                          checked={draft.sidebarStyle === option.value}
                          onChange={() => patch({ sidebarStyle: option.value })}
                          className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
                        />
                        <span className="min-w-0">
                          <span className="block text-[11px] font-medium">{option.label}</span>
                          <span className="block text-[10px] text-muted-foreground">{option.text}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="brand-radius" className="text-[10px] font-medium uppercase text-muted-foreground">
                    Corner radius
                  </Label>
                  <select
                    id="brand-radius"
                    value={draft.borderRadius}
                    onChange={(event) => patch({ borderRadius: event.target.value as BrandingRadius })}
                    className={`${fieldClass} w-full`}
                  >
                    {radiusOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label} — {option.text}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {tab === "terms" && (
              <>
                <p className="text-[10px] text-muted-foreground">
                  Churches word the same things differently. Pick the words your congregation already uses.
                </p>
                {(terminologyFields ?? []).map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label htmlFor={`term-${field.key}`} className="text-[10px] font-medium uppercase text-muted-foreground">
                      {field.label}
                    </Label>
                    <Input
                      id={`term-${field.key}`}
                      list={`term-options-${field.key}`}
                      value={draft.terminology?.[field.key] ?? ""}
                      onChange={(event) =>
                        patch({ terminology: { ...defaultTerminology, ...(draft.terminology ?? {}), [field.key]: event.target.value } })
                      }
                      className={fieldClass}
                      maxLength={60}
                    />
                    <datalist id={`term-options-${field.key}`}>
                      {field.options.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                  </div>
                ))}
              </>
            )}
          </fieldset>

          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
            <Button size="sm" className="text-xs" disabled={status === "saving" || !canEdit} onClick={() => void save()}>
              {status === "saving" ? "Saving…" : "Save brand changes"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-xs"
              disabled={status === "saving" || !canEdit}
              onClick={() => {
                const row = starterBranding({ id: saved.churchId, name: saved.name, slug: saved.slug });
                patch({
                  tagline: row.tagline,
                  logoUrl: null,
                  logoDarkUrl: null,
                  logoIconUrl: null,
                  faviconUrl: null,
                  appleTouchIconUrl: null,
                  primaryColor: row.primaryColor,
                  accentColor: row.accentColor,
                  sidebarStyle: row.sidebarStyle,
                  borderRadius: row.borderRadius,
                  terminology: row.terminology,
                });
                setNotice("Back to the neutral defaults. Press Save brand changes to keep them.");
              }}
            >
              Reset to default
            </Button>
            <span className="text-[10px] text-muted-foreground">Saved to this church only, so other churches never change.</span>
          </div>
        </section>

        <section className="space-y-3">
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="mb-2 text-[10px] font-medium uppercase text-muted-foreground">Preview</p>
            <div className="overflow-hidden rounded-md border border-border">
              <div className="flex items-center gap-2 px-3 py-2" style={{ backgroundColor: draft.primaryColor, color: primaryForeground }}>
                {draft.logoUrl ? (
                  <img src={draft.logoUrl} alt={`${previewName} logo`} className="h-5 w-auto max-w-32 object-contain" />
                ) : (
                  <span className="text-[11px] font-semibold">{previewName}</span>
                )}
                <span className="ml-auto rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: draft.accentColor, color: accentForeground }}>
                  Member sign in
                </span>
              </div>
              <div className="flex">
                <div className="w-28 shrink-0 space-y-1 p-2" style={{ backgroundColor: sidebar.surface, color: sidebar.foreground }}>
                  {["Dashboard", "Members", "Attendance", "Finance"].map((label, index) => (
                    <p
                      key={label}
                      className="rounded px-1.5 py-1 text-[10px] font-medium"
                      style={index === 0 ? { backgroundColor: sidebar.activeSurface, color: sidebar.activeForeground } : { color: sidebar.muted }}
                    >
                      {label}
                    </p>
                  ))}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 p-2">
                  <p className="text-[11px] font-semibold" style={{ color: draft.primaryColor }}>
                    {draft.terminology?.attendanceTerm ?? "Sunday Service"}
                  </p>
                  {draft.tagline && <p className="text-[10px] text-muted-foreground">{draft.tagline}</p>}
                  <span className="inline-block rounded px-2 py-1 text-[10px] font-medium" style={{ backgroundColor: draft.primaryColor, color: primaryForeground }}>
                    Check in
                  </span>
                  <span className="ml-1 inline-block rounded px-2 py-1 text-[10px] font-medium" style={{ backgroundColor: draft.accentColor, color: accentForeground }}>
                    Add member
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1 rounded-lg border border-border bg-card px-3 py-2.5 text-[10px]">
            <p className="text-[11px] font-semibold">Readability</p>
            <p className="text-muted-foreground">Text on primary: {contrastVerdict(draft.primaryColor, primaryForeground)}</p>
            <p className="text-muted-foreground">Text on accent: {contrastVerdict(draft.accentColor, accentForeground)}</p>
            <p className="text-muted-foreground">
              Primary vs white page: {contrastRatio(draft.primaryColor, "#ffffff").toFixed(1)}:1
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card px-3 py-2.5 text-[10px] text-muted-foreground">
            Wording in use: {draft.terminology?.leaderTerm ?? "Senior Pastor"} · {draft.terminology?.financeTerm ?? "Tithes & Offering"} ·{" "}
            {draft.terminology?.ministryTerm ?? "Ministries"}
          </div>
        </section>
      </div>
    </div>
  );
}

function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (next: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[10px] font-medium uppercase text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={/^#[\da-f]{6}$/i.test(value) ? value : "#172B4D"}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="h-8 w-10 cursor-pointer rounded-md border border-input bg-background p-0.5"
        />
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          placeholder="#172B4D"
          maxLength={7}
          className={`${fieldClass} w-28 font-mono`}
        />
      </div>
    </div>
  );
}

/** The saved row, back into the shape the form edits. */
function toDraft(row: ChurchBranding): BrandingDraft {
  return {
    name: row.name,
    tagline: row.tagline,
    logoUrl: row.logoUrl,
    logoDarkUrl: row.logoDarkUrl,
    logoIconUrl: row.logoIconUrl,
    faviconUrl: row.faviconUrl,
    appleTouchIconUrl: row.appleTouchIconUrl,
    primaryColor: row.primaryColor,
    accentColor: row.accentColor,
    sidebarStyle: row.sidebarStyle,
    borderRadius: row.borderRadius,
    terminology: row.terminology,
  };
}

/** Read a picked file as base64, which is what the upload call carries. */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file. Try another image."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export type { BrandingSidebarStyle };
