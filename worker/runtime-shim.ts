// Stands in for the app framework's server helpers inside the ccos-api worker.
// The worker puts its incoming request in storage, so the same code paths
// (session cookie, actor header, console cookie) read it without the framework.
import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<Request>();

export function runWithRequest<T>(request: Request, fn: () => T): T {
  return storage.run(request, fn);
}

export function getRequest(): Request {
  const request = storage.getStore();
  if (!request) throw new Error("No request in flight.");
  return request;
}

export function getRequestHeader(name: string): string | undefined {
  return getRequest().headers.get(name) ?? undefined;
}

export function getCookie(name: string): string | undefined {
  const header = getRequest().headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=").trim() || undefined;
  }
  return undefined;
}
