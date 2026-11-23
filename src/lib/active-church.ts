// Which church the portal is working on, remembered in the browser.
//
// Every portal page reads this one value and sends it with every request, so a
// person on church B never sees church A's rows. The server resolves it to a
// real church and refuses a name that does not exist — the browser is only a
// convenience, never the security.
import { useEffect, useState } from "react";
import { listChurchesFn } from "@/features/membership/membership.functions";
import { useAuth } from "./auth-query";
import { getCookieConsent } from "./cookie-consent";
import { demoChurch, isDemoMode } from "./demo-church";

export type TenantOption = { id: string; name: string; slug: string };

const STORAGE_KEY = "ccos.activeChurch";

function readStored(): string | null {
  // Remembering the last church is a preference, so it only happens when the
  // visitor left Functional Preferences on in Cookie Preferences.
  if (!getCookieConsent().functional) return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** The active church id, the church list, and a setter that remembers the choice. */
export function useActiveChurch() {
  const auth = useAuth();
  const [churches, setChurches] = useState<TenantOption[]>([]);
  const [churchId, setChurchId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (auth.authenticated) {
      setChurches([{ id: auth.user.churchId, name: auth.user.church.name, slug: auth.user.church.slug }]);
      setChurchId(auth.user.churchId); setLoading(false); return;
    }
    // A demo visitor is confined to the bundled demo church. Real churches are
    // never listed here, so a demo can never open GNCCC or an unpublished one.
    if (isDemoMode()) {
      setChurches([{ id: demoChurch.id, name: demoChurch.name, slug: demoChurch.slug }]);
      setChurchId(demoChurch.id);
      setLoading(false);
      return;
    }
    let live = true;
    listChurchesFn()
      .then((rows) => {
        if (!live) return;
        // The demo church leads the list and is the only church a visitor with
        // no account may edit; real churches follow and stay read-only.
        const options = [{ id: demoChurch.id, name: demoChurch.name, slug: demoChurch.slug }, ...rows];
        setChurches(options);
        const stored = readStored();
        const chosen = (stored && options.some((row) => row.id === stored) ? stored : options[0]?.id) ?? undefined;
        setChurchId(chosen);
        setLoading(false);
      })
      .catch(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [auth]);

  function selectChurch(next: string) {
    if (auth.authenticated && auth.user.churchId !== next) return;
    setChurchId(next);
    if (!getCookieConsent().functional) return;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage blocked: the choice still applies for this page.
    }
  }

  return { churches, churchId, selectChurch, loading };
}
