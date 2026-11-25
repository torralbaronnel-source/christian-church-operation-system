// Where the CCOS API lives. The app is hosted on the platform, while the API
// runs as the `ccos-api` worker, so every browser call names that base.
// VITE_API_BASE points a deployment at it (or at a staging worker).
import { currentHostResolution, type HostResolution } from "./host-resolution";

const CONFIGURED = import.meta.env["VITE_API_BASE"] as string | undefined;

/**
 * The API base a page running on this host should call.
 *
 * A church's free subdomain is served by the edge worker, and that same worker
 * answers `/api` on the very same address. Calling it there means a church
 * portal only needs the name the visitor already typed: no second hostname to
 * resolve — or to be blocked by a filter or a stale cache — and the session
 * cookie stays first-party on the exact host in the address bar.
 *
 * The platform's own root keeps the configured base, because that page is
 * hosted outside the worker.
 */
export function apiBaseFor(
  host: Pick<HostResolution, "subdomainSlug">,
  configured: string | null | undefined,
): string {
  // `""` means "same host", which is what a relative `/api/...` path resolves to.
  if (host.subdomainSlug) return "";
  return (configured ?? "").trim().replace(/\/+$/, "");
}

/** `https://ccos-api.…` with no trailing slash, or "" for the same host. */
export function apiBase(): string {
  return apiBaseFor(currentHostResolution(), CONFIGURED);
}

/** The full address of an API path such as `/api/auth/me`. */
export function apiUrl(path: string): string {
  return `${apiBase()}${path}`;
}
