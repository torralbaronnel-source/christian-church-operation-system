import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

import { CookiePreferences } from "./CookiePreferences";
import { hasCookieConsent, useCookiePreferences } from "@/lib/cookie-consent";

/**
 * The cookie banner a visitor meets before anything optional runs.
 *
 * It shows only when no choice is on file — a person who already declined is
 * not asked again on every page load, because a banner that keeps reappearing
 * is the reason people install blockers. What it does before a choice is the
 * point: optional storage is off in `cookie-consent.ts`, so declining actually
 * means nothing optional was ever loaded, not that it stopped later.
 *
 * The answer is only known in the browser, so the banner appears after mount.
 * Rendering it on the server would paint it for everyone and then remove it for
 * the people who already answered.
 */
export function CookieConsentBanner() {
  const [shown, setShown] = useState(false);
  const prefs = useCookiePreferences();

  useEffect(() => {
    const sync = () => setShown(!hasCookieConsent());
    sync();
    window.addEventListener("ccos:cookie-consent", sync);
    return () => window.removeEventListener("ccos:cookie-consent", sync);
  }, []);

  if (!shown) return null;

  return (
    <>
      <CookiePreferences
        open={prefs.open}
        onOpenChange={prefs.setOpen}
        consent={prefs.consent}
        onSave={prefs.save}
      />
      <section
        role="dialog"
        aria-modal="false"
        aria-labelledby="cookie-banner-title"
        aria-describedby="cookie-banner-detail"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card shadow-[0_-8px_24px_-16px_rgba(0,0,0,0.45)]"
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
          <div className="min-w-0">
            <p id="cookie-banner-title" className="text-sm font-semibold text-foreground">
              We use cookies
            </p>
            <p id="cookie-banner-detail" className="mt-1 text-xs leading-relaxed text-muted-foreground">
              We use cookies and similar technologies to run this site, measure traffic and improve our work.
              Decline and we load no analytics or advertising tools at all. See our{" "}
              <Link to="/privacy" className="text-foreground underline underline-offset-2">
                Privacy Policy
              </Link>
              .
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => prefs.setOpen(true)}
              className="rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Preferences
            </button>
            <button
              type="button"
              onClick={() => prefs.save({ functional: false, analytics: false, marketing: false }, "decline_all")}
              className="rounded-full border border-input bg-background px-5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() => prefs.save({ functional: true, analytics: true, marketing: true }, "accept_all")}
              className="rounded-full bg-primary px-5 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Accept
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
