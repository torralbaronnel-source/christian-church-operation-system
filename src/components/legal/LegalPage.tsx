import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

/** The frame shared by the public legal pages: no church shell, just the text. */
export function LegalPage({
  title,
  subtitle,
  updated,
  children,
}: {
  title: string;
  subtitle: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-3">
          <Link to="/platform" className="flex items-center gap-2 text-sm font-semibold">
            <img src="/brand/coss-mark.png" alt="" className="h-6 w-auto object-contain" />
            COSS
          </Link>
          <Link to="/platform" className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to site
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-6 py-12">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{subtitle}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-xs text-muted-foreground">Last updated: {updated}</p>
        <div className="mt-10 space-y-10">{children}</div>
      </div>
      <footer className="mx-auto max-w-3xl px-6 py-8 text-xs text-muted-foreground">
        <nav className="flex flex-wrap items-center gap-3">
          <Link to="/terms" className="hover:text-foreground">Terms of Use</Link>
          <span aria-hidden>·</span>
          <Link to="/privacy" className="hover:text-foreground">Privacy Notice</Link>
          <span aria-hidden>·</span>
          <Link to="/platform" className="hover:text-foreground">COSS home</Link>
        </nav>
        <p className="mt-3">© 2026 COSS — Christian Church Operation System · RA 10173 compliant</p>
      </footer>
    </main>
  );
}

/** One numbered section of a legal page. */
export function LegalSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight">{heading}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/** A paragraph with a bold lead-in, e.g. "**Customer Ownership:** each church…". */
export function LegalPoint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="font-medium text-foreground">{label}:</span> {children}
    </p>
  );
}
