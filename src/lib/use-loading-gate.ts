import { useEffect, useRef, useState } from "react";
import { remainingGateMs, shouldShowSkeleton } from "@/lib/loading-motion";

/**
 * Says whether a skeleton should be on screen right now.
 *
 * Two waits are being solved here, and they are not the same wait:
 *
 * - The **request wait**, which nobody controls. Holding a blank card does not
 *   make data arrive sooner, so nothing here delays the request or the response.
 * - The **surface wait**, which is ours. A response that lands in 20ms would
 *   otherwise flash a placeholder for a single frame, which reads as a glitch
 *   rather than as loading. So once a skeleton has appeared, it stays for at
 *   least the gate before it is taken away.
 *
 * The countdown starts when the skeleton first appears, never on mount: a screen
 * that opens with its data already cached shows no placeholder at all.
 */
export function useLoadingGate(loading: boolean, hasData: boolean): boolean {
  const skeleton = shouldShowSkeleton(loading, hasData);
  const startedAt = useRef<number | null>(null);
  const [released, setReleased] = useState(false);

  if (skeleton && startedAt.current === null) startedAt.current = Date.now();

  useEffect(() => {
    if (skeleton) {
      setReleased(false);
      return;
    }
    // Nothing was ever shown, so there is no gate to honour.
    if (startedAt.current === null) return;
    const wait = remainingGateMs(startedAt.current);
    if (wait <= 0) {
      startedAt.current = null;
      setReleased(true);
      return;
    }
    const timer = setTimeout(() => {
      startedAt.current = null;
      setReleased(true);
    }, wait);
    return () => clearTimeout(timer);
  }, [skeleton]);

  if (skeleton) return true;
  // The data has arrived; until the gate releases, the skeleton stays so the two
  // do not flicker past each other.
  return !released && startedAt.current !== null;
}

/** The plain sentence a screen reader hears while the portal is still arriving. */
export const LOADING_TEXT = "Loading your church…";
