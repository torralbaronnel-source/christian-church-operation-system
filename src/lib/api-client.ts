import { apiUrl } from "./api-base";
import { sessionHeaders } from "./auth-query";

// One way to call the CCOS API from a browser.
//
// Every module's client-callable wrapper will use this instead of an in-app
// server function, so the transport lives in one place:
//   - the request always goes to the `ccos-api` worker (through `apiUrl`);
//   - the session rides along both as a cookie and as a bearer header, because
//     an embedded preview can drop our SameSite cookie;
//   - a failed call throws the server's own message, never a blank screen, so a
//     refused or broken endpoint is visible rather than silently ignored.
export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON body, serialized here. */
  body?: unknown;
  /** The signed-in person this call acts for, when the server needs the hint. */
  actor?: string | null;
  signal?: AbortSignal;
};

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const headers = sessionHeaders();
  if (options.actor) headers.set("X-CCOS-Actor", options.actor);
  // The API runs on its own host, so it cannot tell which church address the
  // visitor is on from the request alone. The page names it here, and that is the
  // only thing a write is allowed to say about a tenant: every server function
  // still derives the real church from the session.
  if (typeof window !== "undefined" && window.location?.host) {
    headers.set("X-CCOS-Host", window.location.host);
  }
  const init: RequestInit = {
    method: options.method ?? "GET",
    credentials: "include",
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    ...(options.signal ? { signal: options.signal } : {}),
  };

  let response: Response;
  try {
    response = await fetch(apiUrl(path), init);
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }

  // Read as text first: a proxy or crash page answers with HTML, and a JSON
  // parse of "<!DOCTYPE …" would hide the real problem behind a syntax error.
  const raw = await response.text().catch(() => "");
  const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
  const payload = isJson && raw ? safeParse<T & { error?: string }>(raw) : null;

  if (!response.ok) {
    if (payload?.error) throw new Error(payload.error);
    if (response.status === 401) throw new Error("Sign in required.");
    if (response.status === 403) throw new Error("Permission denied.");
    if (response.status === 404) throw new Error("That endpoint no longer exists on the API.");
    if (response.status >= 500) throw new Error("The API is temporarily unavailable. Try again.");
    throw new Error(`Request failed with status ${response.status}.`);
  }
  if (payload === null) throw new Error("The server returned an unexpected response. Try again.");
  return payload as T;
}

function safeParse<T>(body: string): T | null {
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}
