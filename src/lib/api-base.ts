// Where the CCOS API lives. The app is hosted on the platform, while the API
// runs as the `ccos-api` worker, so every browser call names that base.
// VITE_API_BASE points a deployment at it (or at a staging worker).
const CONFIGURED = import.meta.env["VITE_API_BASE"] as string | undefined;

/** `https://ccos-api.…` with no trailing slash, or "" for the same host. */
export function apiBase(): string {
  return (CONFIGURED ?? "").trim().replace(/\/+$/, "");
}

/** The full address of an API path such as `/api/auth/me`. */
export function apiUrl(path: string): string {
  return `${apiBase()}${path}`;
}
