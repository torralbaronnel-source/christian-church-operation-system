import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Church, Clock, MapPin, Phone, ArrowRight, Heart, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingSkeleton } from "@/components/portal-skeletons";
import { useLoadingGate } from "@/lib/use-loading-gate";
import { domainChurchQuery } from "@/lib/auth-query";
import { parseServiceTimes } from "@/lib/church-directory";
import { PrayerSection } from "@/features/church-landing/PrayerSection";
import { applyChurchTheme } from "@/lib/church-theme";
import type { ChurchBrand } from "@/lib/auth-directory";

/**
 * The church's public welcome page.
 *
 * A visitor who is not signed in lands here instead of on the sign-in screen,
 * so the congregation and the community see the church's own name, service
 * times and address first — the white-label promise. Members press "Member
 * sign in" to reach the portal.
 *
 * Nothing private belongs on this page: every field shown comes from
 * `ChurchPublicProfile`, which holds only what the church chose to publish.
 */
export function ChurchLanding({ provided }: { provided?: ChurchBrand | null }) {
  const { data: brand, isPending, error } = useQuery({ ...domainChurchQuery, enabled: provided === undefined });
  const church = provided ?? brand ?? null;
  const [showSignIn, setShowSignIn] = useState(false);
  // The welcome page holds its placeholder under the same gate as the portal, so
  // a fast lookup does not flash a skeleton and a slow one is not padded.
  const released = useLoadingGate(provided === undefined && isPending, Boolean(church));

  if (provided === undefined && isPending) {
    return released ? <LandingSkeleton /> : null;
  }
  if (provided === undefined && error) {
    return <div role="alert" className="grid min-h-dvh place-items-center bg-background text-sm text-destructive">Could not load this church. Please refresh.</div>;
  }
  // No tenant on this address: the platform handles its own host, so nothing
  // is drawn rather than guessing a church.
  if (!church) return null;

  const serviceTimes = parseServiceTimes(church.serviceTimes);
  applyChurchTheme(church);

  return (
    <main className="min-h-dvh bg-background">
      <Header church={church} onSignIn={() => setShowSignIn(true)} />
      <Hero church={church} onSignIn={() => setShowSignIn(true)} />
      <section className="mx-auto grid max-w-5xl gap-4 px-6 py-14 sm:grid-cols-2">
        <ServiceTimesCard church={church} serviceTimes={serviceTimes} />
        <VisitCard church={church} />
      </section>
      {/* A need can be sent from here without an account, and the sender picks the wall. */}
      <PrayerSection slug={church.slug} churchName={church.name} />
      <section className="border-t border-border bg-card">
        <div className="mx-auto max-w-5xl px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">Already part of the team? Update your profile and services in the members&apos; portal.</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Button asChild className="h-10">
              <Link to="/login">Member sign in <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            <Button asChild variant="outline" className="h-10">
              <Link to="/support">Need help? Contact support</Link>
            </Button>
          </div>
        </div>
      </section>
      <Footer church={church} />
      {showSignIn ? <SignInHint onClose={() => setShowSignIn(false)} /> : null}
    </main>
  );
}

function Header({ church, onSignIn }: { church: ChurchBrand; onSignIn: () => void }) {
  return (
    <header className="border-b border-border bg-background/80 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          {church.logoUrl ? (
            <img src={church.logoUrl} alt={church.name} className="h-8 w-8 shrink-0 object-contain" />
          ) : (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Church className="h-4 w-4" /><span className="sr-only">{church.name}</span></span>
          )}
          <span className="truncate">{church.name}</span>
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" className="h-9 px-3 text-sm" onClick={onSignIn}>
            <LogIn className="mr-2 h-4 w-4" /> Sign in
          </Button>
        </div>
      </div>
    </header>
  );
}

function Hero({ church, onSignIn }: { church: ChurchBrand; onSignIn: () => void }) {
  return (
    <section className="border-b border-border bg-primary text-primary-foreground">
      <div className="mx-auto max-w-5xl px-6 py-16 sm:py-20">
        <p className="text-xs font-medium uppercase tracking-wide text-primary-foreground/70">{church.name}</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight sm:text-4xl">Welcome to our church</h1>
        <p className="mt-4 max-w-2xl text-base text-primary-foreground/90">
          {church.welcomeMessage?.trim() || `There is a place for you at ${church.name}. Join us for worship, ministry, and community — everyone is welcome.`}
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-2">
          <Button variant="secondary" className="h-10" onClick={onSignIn}>
            Member sign in <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
          {church.givingUrl ? (
            <Button asChild variant="outline" className="h-10 border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
              <a href={church.givingUrl} target="_blank" rel="noreferrer"><Heart className="mr-2 h-4 w-4" /> Give online</a>
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ServiceTimesCard({ church, serviceTimes }: { church: ChurchBrand; serviceTimes: { label: string; time: string }[] }) {
  return (
    <div className="rounded-lg border border-border bg-card p-6">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Clock className="h-4 w-4 text-primary" /> Service times</h2>
      {serviceTimes.length > 0 ? (
        <ul className="mt-4 divide-y divide-border">
          {serviceTimes.map((entry) => (
            <li key={`${entry.label}-${entry.time}`} className="flex items-baseline justify-between gap-4 py-2.5">
              <span className="text-sm">{entry.label}</span>
              <span className="shrink-0 text-sm font-medium text-muted-foreground">{entry.time}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Service times are not published yet. Your platform administrator can add them in the developer console.
        </p>
      )}
    </div>
  );
}

function VisitCard({ church }: { church: ChurchBrand }) {
  return (
    <div className="rounded-lg border border-border bg-card p-6">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-primary" /> Visit us</h2>
      {church.campusAddress?.trim() ? (
        <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">{church.campusAddress}</p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">The church address is not published yet.</p>
      )}
      {church.contactPhone?.trim() ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Phone className="h-4 w-4 text-primary" />
          <a href={`tel:${church.contactPhone.replace(/[^0-9+]/g, "")}`} className="hover:text-foreground">{church.contactPhone}</a>
        </p>
      ) : null}
      <Button asChild variant="link" className="mt-4 h-auto justify-start px-0 text-sm">
        <Link to="/login">I am a member — sign in</Link>
      </Button>
    </div>
  );
}

function SignInHint({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-lg border border-border bg-card p-4 shadow-lg">
      <p className="text-sm font-medium">Sign in to your church portal</p>
      <p className="mt-1 text-xs text-muted-foreground">Members and volunteers sign in with the email your church registered and the password from your invite.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" className="h-9" onClick={onClose}>Cancel</Button>
        <Button asChild className="h-9"><Link to="/login">Continue to sign in</Link></Button>
      </div>
    </div>
  );
}

function Footer({ church }: { church: ChurchBrand }) {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex flex-wrap items-center justify-between gap-2 px-6 py-6 text-[11px] text-muted-foreground">
        <span>{church.name}</span>
        <span className="flex items-center gap-2">
          <Link to="/terms" className="hover:text-foreground">Terms</Link>
          <span aria-hidden>·</span>
          <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          <span aria-hidden>·</span>
          <Link to="/support" className="hover:text-foreground">Support</Link>
        </span>
      </div>
    </footer>
  );
}
