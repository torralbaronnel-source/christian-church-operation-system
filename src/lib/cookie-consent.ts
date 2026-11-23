// Cookie and storage preferences chosen in the Cookie Preferences dialog.
//
// Only optional storage is controlled here: the sign-in cookies are strictly
// necessary and always on. The choice lives in localStorage under one key, and
// the helpers below read it defensively — a browser that blocks storage simply
// gets the defaults, never an error.
import { useCallback, useEffect, useState } from "react";

export type CookieConsent = {
  necessary: true;
  functional: boolean;
  analytics: boolean;
};

export const CONSENT_STORAGE_KEY = "ccos_cookie_consent";

/** Anything optional switched on — what a visitor sees before choosing. */
export const defaultConsent: CookieConsent = { necessary: true, functional: true, analytics: true };

function readConsent(): CookieConsent {
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return defaultConsent;
    const parsed = JSON.parse(raw) as Partial<CookieConsent>;
    return {
      necessary: true,
      functional: parsed.functional !== false,
      analytics: parsed.analytics !== false,
    };
  } catch {
    return defaultConsent;
  }
}

/** The saved choice, or the defaults when nothing has been chosen yet. */
export function getCookieConsent(): CookieConsent {
  if (typeof window === "undefined") return defaultConsent;
  return readConsent();
}

/** True when the visitor has not made a choice yet. */
export function hasCookieConsent(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(CONSENT_STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

/**
 * Forget functional storage the visitor switched off, so the choice takes effect
 * right away instead of on the next reload.
 */
export function clearFunctionalStorage() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem("ccos.activeChurch");
    document.cookie = "sidebar_state=; path=/; max-age=0";
  } catch {
    // Storage blocked: nothing to clear.
  }
}

/** Save the choice and apply it. Returns the value that was stored. */
export function saveCookieConsent(next: Omit<CookieConsent, "necessary">): CookieConsent {
  const value: CookieConsent = { necessary: true, functional: next.functional, analytics: next.analytics };
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Storage blocked: the choice still applies for this session.
  }
  if (!value.functional) clearFunctionalStorage();
  window.dispatchEvent(new CustomEvent("ccos:cookie-consent", { detail: value }));
  return value;
}

/** True when anonymous performance diagnostics may be sent. */
export function analyticsAllowed(): boolean {
  return getCookieConsent().analytics;
}

/** The dialog state plus open/close, shared by every place that offers the dialog. */
export function useCookiePreferences() {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState<CookieConsent>(defaultConsent);

  useEffect(() => {
    if (!open) return;
    setConsent(getCookieConsent());
  }, [open]);

  const save = useCallback((next: Omit<CookieConsent, "necessary">) => {
    setConsent(saveCookieConsent(next));
    setOpen(false);
  }, []);

  return { open, setOpen, consent, save };
}
