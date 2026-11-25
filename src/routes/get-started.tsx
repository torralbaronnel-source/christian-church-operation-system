import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Globe, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { normalizeSlug, SUBDOMAIN_SUFFIX } from "@/lib/church-directory";
import {
  congregationSizes,
  portalRequestModuleChoices,
  portalUrlForSlug,
  slugApplicationVerdict,
} from "@/lib/portal-requests-directory";
import { submitPortalRequestFn } from "@/lib/portal-requests.functions";
import { portalRequestSubmitSchema } from "@/schemas/portal-requests.schema";
import { PLATFORM_SUPPORT_DISPLAY } from "@/lib/support-contact";

const title = "Get started — request your church portal";
const desc =
  "Ask for a CCOS workspace for your church. Tell us about your church and its leadership, and a person from our team reviews every request.";

export const Route = createFileRoute("/get-started")({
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
  component: GetStartedPage,
});

/**
 * Provinces most churches type. It is a convenience, not a restriction: the field
 * accepts anything, so a church in a province missing from this list is never
 * turned away by a picker.
 */
const provinceHints = [
  "Metro Manila",
  "Cavite",
  "Laguna",
  "Batangas",
  "Rizal",
  "Bulacan",
  "Pampanga",
  "Nueva Ecija",
  "Pangasinan",
  "Ilocos Norte",
  "Ilocos Sur",
  "La Union",
  "Cagayan",
  "Isabela",
  "Bicol (Camarines Sur)",
  "Iloilo",
  "Negros Occidental",
  "Cebu",
  "Bohol",
  "Leyte",
  "Davao del Sur",
  "Misamis Oriental",
  "South Cotabato",
  "Zamboanga del Sur",
];

type FormState = {
  churchName: string;
  desiredSlug: string;
  denominationOrNetwork: string;
  city: string;
  province: string;
  requesterFullName: string;
  requesterRole: string;
  requesterEmail: string;
  requesterPhone: string;
  approxCongregationSize: string;
  currentSystemUsed: string;
  requestReason: string;
  targetLaunchDate: string;
  priorityModules: string[];
  website: string;
};

const emptyForm: FormState = {
  churchName: "",
  desiredSlug: "",
  denominationOrNetwork: "",
  city: "",
  province: "",
  requesterFullName: "",
  requesterRole: "Senior Pastor",
  requesterEmail: "",
  requesterPhone: "",
  approxCongregationSize: "100–300",
  currentSystemUsed: "",
  requestReason: "",
  targetLaunchDate: "",
  priorityModules: ["membership", "attendance", "finance"],
  website: "",
};

function GetStartedPage() {
  const [form, setForm] = useState<FormState>(emptyForm);
  // The address is only auto-filled while the visitor has not typed their own.
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ requestId: string; portalUrl: string; mailed: boolean } | null>(
    null,
  );

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function changeChurchName(value: string) {
    setForm((current) => ({
      ...current,
      churchName: value,
      desiredSlug: slugTouched ? current.desiredSlug : normalizeSlug(value),
    }));
  }

  function toggleModule(id: string) {
    setForm((current) => ({
      ...current,
      priorityModules: current.priorityModules.includes(id)
        ? current.priorityModules.filter((item) => item !== id)
        : [...current.priorityModules, id],
    }));
  }

  const verdict = slugApplicationVerdict(form.desiredSlug, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!verdict.ok) {
      setError(verdict.message);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        churchName: form.churchName,
        desiredSlug: form.desiredSlug,
        denominationOrNetwork: form.denominationOrNetwork || undefined,
        city: form.city,
        province: form.province,
        requesterFullName: form.requesterFullName,
        requesterRole: form.requesterRole,
        requesterEmail: form.requesterEmail,
        requesterPhone: form.requesterPhone,
        approxCongregationSize: form.approxCongregationSize,
        currentSystemUsed: form.currentSystemUsed || undefined,
        requestReason: form.requestReason,
        targetLaunchDate: form.targetLaunchDate || undefined,
        priorityModules: form.priorityModules,
        website: form.website,
      };
      // The same rules the worker applies, applied here first. A missing name or
      // a too-short reason is answered in place, with the schema's own sentence,
      // instead of being typed out twice and drifting apart.
      const checked = portalRequestSubmitSchema.safeParse(payload);
      if (!checked.success) {
        setError(checked.error.issues[0]?.message ?? "Check the details and try again.");
        return;
      }
      const result = await submitPortalRequestFn({ data: payload });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSent({
        requestId: result.request.id,
        portalUrl: result.request.portalUrl,
        mailed: result.mailed,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send your request. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold">
            <img src="/brand/ccos-mark.png" alt="" className="h-7 w-7 rounded-md object-cover" />
            CCOS
          </Link>
          <Link to="/login" search={{}} className="text-sm text-muted-foreground hover:text-foreground">
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-10">
        {sent ? (
          <section className="rounded-lg border border-border bg-card p-7 text-center shadow-sm">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <h1 className="mt-4 text-xl font-semibold">Your request is in the queue</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              A person from our team reviews every church request, usually within 24 to 48 hours.
              {sent.mailed
                ? " A confirmation is on its way to your email."
                : " Keep this reference number: we could not send a confirmation email."}
            </p>
            <dl className="mx-auto mt-6 max-w-sm space-y-2 rounded-md border border-border bg-muted/40 p-4 text-left text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Reference</dt>
                <dd className="font-mono text-xs">{sent.requestId}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Reserved address</dt>
                <dd className="break-all text-right text-xs">{sent.portalUrl}</dd>
              </div>
            </dl>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button asChild variant="outline">
                <Link to="/">
                  <ArrowLeft className="h-4 w-4" /> Back to CCOS
                </Link>
              </Button>
              <Button asChild>
                <a href={`mailto:${PLATFORM_SUPPORT_DISPLAY}`}>Email the team</a>
              </Button>
            </div>
          </section>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Church portal request
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Get your church on CCOS</h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
              Tell us about your church and the person who will run the workspace. We check every
              request by hand, so the portal you get is set up with your own roles, money accounts
              and member roll — not a blank demo.
            </p>
            <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> Reviewed by a person, not a robot
              </span>
              <span className="flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5" /> Your own address, on {SUBDOMAIN_SUFFIX}
              </span>
            </div>

            <form onSubmit={submit} className="mt-8 space-y-8">
              <section className="space-y-4">
                <h2 className="text-sm font-semibold">1. Your church</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Church name" htmlFor="church-name" required>
                    <Input
                      id="church-name"
                      value={form.churchName}
                      onChange={(event) => changeChurchName(event.target.value)}
                      placeholder="Cornerstone Community Church"
                      required
                    />
                  </Field>
                  <Field
                    label="Address you would like"
                    htmlFor="church-slug"
                    required
                    hint={
                      verdict.ok ? (
                        <span className="text-emerald-600">{portalUrlForSlug(verdict.slug)}</span>
                      ) : (
                        <span className="text-destructive">{verdict.message}</span>
                      )
                    }
                  >
                    <Input
                      id="church-slug"
                      value={form.desiredSlug}
                      onChange={(event) => {
                        setSlugTouched(true);
                        set("desiredSlug", event.target.value);
                      }}
                      placeholder="cornerstone-qc"
                      required
                    />
                  </Field>
                  <Field
                    label="Denomination or network"
                    htmlFor="church-network"
                    hint="Optional — Independent, Assemblies of God, CCF network…"
                  >
                    <Input
                      id="church-network"
                      value={form.denominationOrNetwork}
                      onChange={(event) => set("denominationOrNetwork", event.target.value)}
                    />
                  </Field>
                  <Field label="Congregation size" htmlFor="church-size" required>
                    <select
                      id="church-size"
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={form.approxCongregationSize}
                      onChange={(event) => set("approxCongregationSize", event.target.value)}
                    >
                      {congregationSizes.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="City or municipality" htmlFor="church-city" required>
                    <Input
                      id="church-city"
                      value={form.city}
                      onChange={(event) => set("city", event.target.value)}
                      placeholder="Quezon City"
                      required
                    />
                  </Field>
                  <Field label="Province" htmlFor="church-province" required>
                    <Input
                      id="church-province"
                      list="province-hints"
                      value={form.province}
                      onChange={(event) => set("province", event.target.value)}
                      placeholder="Metro Manila"
                      required
                    />
                    <datalist id="province-hints">
                      {provinceHints.map((province) => (
                        <option key={province} value={province} />
                      ))}
                    </datalist>
                  </Field>
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-sm font-semibold">2. Who is asking</h2>
                <p className="text-xs text-muted-foreground">
                  This person becomes the church's first administrator — and its first member on the
                  roll, with a permanent member number.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name" htmlFor="requester-name" required>
                    <Input
                      id="requester-name"
                      value={form.requesterFullName}
                      onChange={(event) => set("requesterFullName", event.target.value)}
                      placeholder="Pastor David Santos"
                      required
                    />
                  </Field>
                  <Field label="Role in the church" htmlFor="requester-role" required>
                    <Input
                      id="requester-role"
                      value={form.requesterRole}
                      onChange={(event) => set("requesterRole", event.target.value)}
                      placeholder="Senior Pastor"
                      required
                    />
                  </Field>
                  <Field label="Email address" htmlFor="requester-email" required>
                    <Input
                      id="requester-email"
                      type="email"
                      autoComplete="email"
                      value={form.requesterEmail}
                      onChange={(event) => set("requesterEmail", event.target.value)}
                      placeholder="pastor@church.ph"
                      required
                    />
                  </Field>
                  <Field label="Mobile number" htmlFor="requester-phone" required>
                    <Input
                      id="requester-phone"
                      type="tel"
                      autoComplete="tel"
                      value={form.requesterPhone}
                      onChange={(event) => set("requesterPhone", event.target.value)}
                      placeholder="0917 555 0192"
                      required
                    />
                  </Field>
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="text-sm font-semibold">3. What you need</h2>
                <Field
                  label="What are you using now?"
                  htmlFor="church-system"
                  hint="Optional — notebooks, spreadsheets, another system."
                >
                  <Input
                    id="church-system"
                    value={form.currentSystemUsed}
                    onChange={(event) => set("currentSystemUsed", event.target.value)}
                    placeholder="Excel and a group chat"
                  />
                </Field>
                <Field
                  label="Why do you want CCOS?"
                  htmlFor="church-reason"
                  required
                  hint="A sentence or two is enough. At least 20 characters."
                >
                  <Textarea
                    id="church-reason"
                    rows={4}
                    value={form.requestReason}
                    onChange={(event) => set("requestReason", event.target.value)}
                    placeholder="We need Sunday check-in, tithe records and a member directory in one place."
                    required
                  />
                </Field>
                <div className="space-y-2">
                  <Label>Modules to switch on first</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {portalRequestModuleChoices.map((choice) => (
                      <label
                        key={choice.id}
                        className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={form.priorityModules.includes(choice.id)}
                          onChange={() => toggleModule(choice.id)}
                        />
                        {choice.name}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dashboard, User Management and Settings are always included.
                  </p>
                </div>
                <Field
                  label="When do you hope to start?"
                  htmlFor="church-launch"
                  hint="Optional — “as soon as possible”, “next month”, “after Easter”."
                >
                  <Input
                    id="church-launch"
                    value={form.targetLaunchDate}
                    onChange={(event) => set("targetLaunchDate", event.target.value)}
                  />
                </Field>
              </section>

              {/* The honeypot: hidden from people, irresistible to bots. */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="website">Website</label>
                <input
                  id="website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(event) => set("website", event.target.value)}
                />
              </div>

              {error && (
                <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="lg" disabled={busy}>
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                    </>
                  ) : (
                    <>
                      Send my request <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
                <p className="text-xs text-muted-foreground">
                  We never ask for a password here. Sign-in details arrive by email once your
                  church is ready.
                </p>
              </div>
            </form>
          </>
        )}
      </main>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  required,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
