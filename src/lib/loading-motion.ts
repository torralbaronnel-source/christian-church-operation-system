/**
 * The loading gate the church portal shows under.
 *
 * Two different waits are being solved here, and mixing them up is what makes a
 * portal feel slow or jumpy:
 *
 * - The **api wait**, which nobody controls. A page cannot be shown before its
 *   data arrives, and holding a blank card longer does not make the data arrive
 *   sooner. So nothing adds a delay to the request itself.
 * - The **surface wait**, which is ours to decide. If data lands in 20ms and the
 *   skeleton disappears instantly, the card pops in from nowhere; if the skeleton
 *   is up for a bare second, it reads as a glitch. A short, steady minimum keeps
 *   the placeholder and the content landing together instead of flickering past
 *   each other.
 *
 * So `GATE_MS` is the shortest a skeleton may stay on screen. A slow response is
 * never padded past its own time, and a fast one is not stretched into a wait.
 */
export const GATE_MS = 150;

/**
 * How long a skeleton that started at `startedAt` must still stay up.
 *
 * Returns 0 once the gate has already passed, so a response slower than the gate
 * is shown the moment it arrives — the gate can only shorten a flicker, never
 * lengthen a real wait.
 */
export function remainingGateMs(startedAt: number, now: number = Date.now()): number {
  const elapsed = now - startedAt;
  if (!Number.isFinite(elapsed) || elapsed < 0) return GATE_MS;
  return Math.max(0, GATE_MS - elapsed);
}

/**
 * Whether a skeleton should be drawn at all, from what the screen knows.
 *
 * A screen that already holds its data must not flash a placeholder while a
 * background refetch runs, so `loading` alone is not enough: the data has to be
 * missing too. That is the difference between "arriving" and "refresh quietly in
 * the background".
 */
export function shouldShowSkeleton(loading: boolean, hasData: boolean): boolean {
  return loading && !hasData;
}

/**
 * The class a skeleton region carries once the gate is released.
 *
 * The fade is opacity only — a skeleton that grows or collapses its own height
 * forces the page below it to re-layout, which is the jump this gate exists to
 * avoid. Under `prefers-reduced-motion` the stylesheet drops both the pulse and
 * this fade to a plain cut.
 */
export function skeletonReleaseClass(released: boolean): string {
  return released ? "portal-skeleton is-released" : "portal-skeleton";
}
