import { sameOrigin } from "./auth-directory";

/**
 * Which calling sites the API may answer with CORS headers.
 *
 * The rule is deliberately the **same** set of hosts `sameOrigin` trusts for
 * writes. Reflecting any caller's origin back next to
 * `Access-Control-Allow-Credentials: true` would let any page a signed-in person
 * visits read their church data from another address. Because this set is never
 * wider than the write guard, a read becomes no more exposed than a write already
 * is — and a stranger gets no CORS headers at all, so the browser refuses the
 * reply rather than handing it to the stranger's code.
 *
 * `null` means "send nothing": the browser then blocks the cross-site reply.
 */
export type CorsDecision = {
  /** The origin to echo, or `null` when this caller must not be answered. */
  origin: string | null;
  /** Only true alongside a trusted origin — a stranger never gets credentials. */
  credentials: boolean;
};

/** Decide what CORS headers, if any, a request may be answered with. */
export function corsDecision(request: Request): CorsDecision {
  const origin = request.headers.get("origin");
  // A call with no Origin is not a cross-site call: server-to-server and the
  // app's own same-origin fetches need no CORS headers, so send none.
  if (!origin) return { origin: null, credentials: false };
  if (!sameOrigin(request)) return { origin: null, credentials: false };
  return { origin, credentials: true };
}
