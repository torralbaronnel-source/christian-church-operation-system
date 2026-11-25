import { Link } from "@tanstack/react-router";
import { enterDemoMode } from "@/lib/demo-church";
import { CalendarCheck, QrCode, Globe, ShieldCheck, Check, X, ArrowRight, Lock, Zap, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CookiePreferences, CookiePreferencesLink, useCookiePreferencesDialog } from "@/components/legal/CookiePreferences";

/**
 * The platform's public product page.
 *
 * It is shown at the platform root (`coss.life`) to a visitor who is not signed
 * in, and at `/platform` for a direct link. A church's own address never shows
 * it: that address belongs to the church.
 */

/**
 * "View live demo" enters demo mode first, so the visitor lands on the bundled
 * demo church and never on a real church's records.
 */
function DemoLink({ label = "View live demo" }: { label?: string }) {
  return (
    <Link
      to="/"
      onClick={() => {
        enterDemoMode();
        // This product page is itself the platform root, so a router visit to "/"
        // from here is a visit to the page the visitor is already standing on:
        // nothing remounts, the stored demo flag is never read, and the button
        // looks dead. A full load is the one thing that makes the demo real.
        window.location.assign("/");
      }}
    >
      {label}
    </Link>
  );
}

const features = [
  { icon: CalendarCheck, t: "Central scheduling, ministry lineups", d: "The office opens Sunday service slots once. Worship, Tech, Ushers and Kids ministries see them on their calendars and fill their own lineups.", span: "md:col-span-2" },
  { icon: QrCode, t: "Permanent member QR", d: "Every member gets a digital ID card. Scan at the door for sub-second check-in.", span: "" },
  { icon: Globe, t: "Your own domain", d: "Each church gets a public website on its own domain, powered by one shared platform.", span: "" },
  { icon: ShieldCheck, t: "Module directors & permissions", d: "Appoint heads for each department, name your own roles, and set read, write and delete access per module.", span: "md:col-span-2" },
];

const tiers = [
  { name: "Seed", who: "Church plants and small fellowships", items: ["Up to 200 active members", "Member directory & QR IDs", "Attendance check-in"] },
  { name: "Growth", who: "Growing local churches", items: ["Unlimited ministries", "Weekly rostering & lineups", "Announcements", "Custom roles"], featured: true },
  { name: "Movement", who: "Multi-site organizations", items: ["Custom domains per branch", "Regional & district reports", "Enterprise administration"] },
];

export function PlatformLanding() {
  const cookies = useCookiePreferencesDialog();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <span className="flex items-center gap-2 font-bold"><img src="/brand/ccos-mark.png" alt="" className="h-7 w-7 rounded-md object-cover" />CCOS</span>
          <nav className="hidden gap-6 text-sm text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#compare" className="hover:text-foreground">Why CCOS</a>
            <a href="#pricing" className="hover:text-foreground">Pricing</a>
          </nav>
          <div className="flex gap-2">
            {/* The sign-in screen, not the root: the root is this page. */}
            <Button asChild variant="ghost" size="sm"><Link to="/login" search={{}}>Sign in</Link></Button>
            <Button asChild size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90"><Link to="/get-started">Get started</Link></Button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-16 pt-20 text-center">
        <p className="mx-auto mb-5 inline-flex rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">Built for Philippine churches · RA 10173 ready</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">Christian Church Operation System</h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-muted-foreground">Replace scattered spreadsheets and group chats. Manage members, Sunday ministry lineups, QR attendance and finances in one fast, secure platform.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg" className="bg-brand text-brand-foreground hover:bg-brand/90"><Link to="/get-started">Get started free <ArrowRight className="h-4 w-4" /></Link></Button>
          <Button asChild size="lg" variant="outline"><DemoLink /></Button>
        </div>
        <div className="mx-auto mt-14 max-w-4xl rounded-lg border border-border bg-card p-4 text-left shadow-sm">
          <div className="mb-4 flex items-center justify-between"><p className="text-sm font-semibold">Sunday, Nov 22 · Readiness</p><span className="rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">3 of 4 ministries ready</span></div>
          <div className="grid gap-3 sm:grid-cols-4">
            {[["Members", "1,250"], ["Checked in", "386"], ["Ministries", "12"], ["Events", "8"]].map(([k, v]) => (
              <div key={k} className="rounded-md border border-border p-3"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 text-2xl font-bold tabular-nums">{v}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-border bg-card">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-6 py-5 text-sm text-muted-foreground md:grid-cols-4">
          {[[Lock, "Encrypted data"], [ShieldCheck, "Data Privacy Act compliant"], [Server, "Reliable cloud hosting"], [Zap, "Sub-second QR check-in"]].map(([I, t]) => {
            const Icon = I as typeof Lock;
            return <span key={t as string} className="flex items-center gap-2"><Icon className="h-4 w-4 text-brand" />{t as string}</span>;
          })}
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-2xl font-semibold tracking-tight">Everything your church runs on</h2>
        <p className="mt-2 text-muted-foreground">Four core capabilities, one consistent system.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {features.map(({ icon: Icon, t, d, span }) => (
            <div key={t} className={`rounded-lg border border-border bg-card p-6 ${span}`}>
              <Icon className="h-5 w-5 text-brand" />
              <h3 className="mt-4 font-semibold">{t}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="compare" className="mx-auto max-w-6xl px-6 pb-20">
        <h2 className="text-2xl font-semibold tracking-tight">The old way vs the CCOS way</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-card p-6">
            <p className="font-semibold">Before</p>
            {["Five separate chat groups for lineups", "Paper attendance sheets", "Lost spreadsheet files", "Manual text blasts"].map((x) => <p key={x} className="mt-3 flex gap-2 text-sm text-muted-foreground"><X className="h-4 w-4 text-destructive" />{x}</p>)}
          </div>
          <div className="rounded-lg border border-brand/30 bg-accent p-6">
            <p className="font-semibold">With CCOS</p>
            {["One-click service slot broadcast", "Real-time readiness dashboard", "Instant QR check-in", "Automatic reports"].map((x) => <p key={x} className="mt-3 flex gap-2 text-sm"><Check className="h-4 w-4 text-brand" />{x}</p>)}
          </div>
        </div>
      </section>

      <section id="pricing" className="border-t border-border bg-card">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-2xl font-semibold tracking-tight">Plans for every stage</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {tiers.map((t) => (
              <div key={t.name} className={`rounded-lg border p-6 ${t.featured ? "border-brand" : "border-border"}`}>
                <p className="font-semibold">{t.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t.who}</p>
                <ul className="mt-5 space-y-2">{t.items.map((i) => <li key={i} className="flex gap-2 text-sm"><Check className="h-4 w-4 text-brand" />{i}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-6 py-14">
          <h2 className="max-w-xl text-2xl font-semibold">Transform how your church ministers this coming Sunday.</h2>
          <Button asChild size="lg" variant="secondary"><DemoLink label="Try the live demo" /></Button>
        </div>
      </section>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-8 text-sm text-muted-foreground">
        <span>© 2026 CCOS — Christian Church Operation System</span>
        <nav className="flex flex-wrap items-center gap-3">
          <Link to="/terms" className="hover:text-foreground">Terms</Link>
          <span aria-hidden>·</span>
          <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          <span aria-hidden>·</span>
          <CookiePreferencesLink onOpen={cookies.openDialog} />
        </nav>
      </footer>
      <CookiePreferences {...cookies.props} />
    </div>
  );
}
