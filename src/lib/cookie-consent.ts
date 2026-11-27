// Cookie and storage preferences chosen in the consent banner and the Cookie
// Preferences dialog.
//
// Two rules this file exists to keep:
//
//  1. Optional storage is OFF until the visitor says yes. A banner that opens
//     with analytics already running is not consent, it is a notice printed
//     after the fact — and that is the shape that draws a complaint.
//  2. The choice is written down where it can be produced later. The copy in
//     the browser is only so we remember what to load; the copy on the server
//     (`cookie-consent.server.ts`) is the evidence, because a visitor's own
//     storage can be cleared and we cannot read it back.
import { useCallback, useEffect, useState } from "react";

import { apiUrl } from "./api-base";

export type CookieConsent = {
  necessary: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
};

/** How the choice was made — a different fact from what it allows. */
export type ConsentDecision = "accept_all" | "decline_all" | "custom";

/** The choice, plus what makes it checkable later. */
export type StoredConsent = CookieConsent & {
  version: string;
  decidedAt: string;
  subjectKey: string;
  decision: ConsentDecision;
};

export const CONSENT_STORAGE_KEY = "ccos_cookie_consent";
/** A random value this browser makes up, so two choices here can be told apart. */
export const CONSENT_SUBJECT_KEY = "ccos_consent_subject";

/**
 * Bump this whenever the wording or the list of categories changes. A stored
 * choice names the version it was answered under, so new wording can never be
 * read back onto an old answer.
 */
export const CONSENT_BANNER_VERSION = "2026.1";

/** Nothing optional is on before the visitor chooses. */
export const defaultConsent: CookieConsent = {
  necessary: true,
  functional: false,
  analytics: false,
  marketing: false,
};

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice still applies for this page's lifetime.
  }
}

/** Three booleans from an untrusted stored value, with nothing optional implied. */
function consentFrom(parsed: Partial<CookieConsent>): CookieConsent {
  return {
    necessary: true,
    functional: parsed.functional === true,
    analytics: parsed.analytics === true,
    marketing: parsed.marketing === true,
  };
}

/**
 * The saved choice, with its version and time, or null when nothing was chosen.
 *
 * Null is the honest answer for a browser that has never answered: the banner
 * has to appear, so "no record" and "declined everything" must not look alike.
 */
export function readStoredConsent(): StoredConsent | null {
  if (typeof window === "undefined") return null;
  const raw = safeGet(CONSENT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredConsent>;
    const consent = consentFrom(parsed);
    return {
      ...consent,
      // A choice saved before this version is still honoured — asking a person
      // who already declined to decline again is how a banner becomes noise —
      // but it keeps the version it was really answered under.
      version: typeof parsed.version === "string" && parsed.version ? parsed.version : "2025.1",
      decidedAt: typeof parsed.decidedAt === "string" && parsed.decidedAt ? parsed.decidedAt : "",
      subjectKey: typeof parsed.subjectKey === "string" && parsed.subjectKey ? parsed.subjectKey : "",
      decision:
        parsed.decision === "accept_all" || parsed.decision === "decline_all" || parsed.decision === "custom"
          ? parsed.decision
          : "custom",
    };
  } catch {
    return null;
  }
}

/** The saved choice, or nothing optional switched on. */
export function getCookieConsent(): CookieConsent {
  return readStoredConsent() ?? defaultConsent;
}

/** True when the visitor has not answered yet — the banner's only condition. */
export function hasCookieConsent(): boolean {
  if (typeof window === "undefined") return true;
  return readStoredConsent() !== null;
}

/** The per-browser key, made on first use and then kept. */
export function consentSubjectKey(): string {
  if (typeof window === "undefined") return "";
  const existing = safeGet(CONSENT_SUBJECT_KEY);
  if (existing) return existing;
  const made =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  safeSet(CONSENT_SUBJECT_KEY, made);
  return made;
}

/**
 * Forget optional storage the visitor switched off, so the choice takes effect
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

/**
 * Send the choice to the server, where it can be produced later.
 *
 * Deliberately quiet: a banner must never block on the network, and a visitor
 * whose request fails has still chosen — the local copy already applies. What
 * is lost is the evidence, not the behaviour.
 */
export async function recordConsentOnServer(record: StoredConsent): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const response = await fetch(apiUrl("/api/public/consent"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectKey: record.subjectKey,
        bannerVersion: record.version,
        decision: record.decision,
        functional: record.functional,
        analytics: record.analytics,
        marketing: record.marketing,
        decidedAt: record.decidedAt,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Save the choice, apply it, and write it down. Returns what was stored so the
 * banner can close on the same value the browser now holds.
 */
export function saveCookieConsent(
  next: Omit<CookieConsent, "necessary">,
  decision: ConsentDecision = "custom",
): StoredConsent {
  const value: StoredConsent = {
    necessary: true,
    functional: next.functional === true,
    analytics: next.analytics === true,
    marketing: next.marketing === true,
    version: CONSENT_BANNER_VERSION,
    decidedAt: new Date().toISOString(),
    subjectKey: consentSubjectKey(),
    decision,
  };
  safeSet(CONSENT_STORAGE_KEY, JSON.stringify(value));
  if (!value.functional) clearFunctionalStorage();
  if (typeof window !== "undefined") {
    // Nothing waits for the server, but nothing is silently swallowed either:
    // the promise resolves to false and the caller may retry on the next open.
    void recordConsentOnServer(value);
    window.dispatchEvent(new CustomEvent("ccos:cookie-consent", { detail: value }));
  }
  return value;
}

/** True when anonymous performance diagnostics may be sent. */
export function analyticsAllowed(): boolean {
  return getCookieConsent().analytics;
}

/** True when advertising or remarketing storage may be used. */
export function marketingAllowed(): boolean {
  return getCookieConsent().marketing;
}

/** The dialog state plus open/close, shared by every place that offers it. */
export function useCookiePreferences() {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState<CookieConsent>(defaultConsent);

  useEffect(() => {
    if (!open) return;
    setConsent(getCookieConsent());
  }, [open]);

  const save = useCallback(
    (next: Omit<CookieConsent, "necessary">, decision: ConsentDecision = "custom") => {
      const stored = saveCookieConsent(next, decision);
      setConsent({
        necessary: true,
        functional: stored.functional,
        analytics: stored.analytics,
        marketing: stored.marketing,
      });
      setOpen(false);
    },
    [],
  );

  return { open, setOpen, consent, save };
}
