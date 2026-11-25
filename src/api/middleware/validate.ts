import type { Context, MiddlewareHandler } from "hono";
import type { ZodTypeAny } from "zod";
import { refusalReply } from "./refusal";

// Request validation as a step in the route, not a line inside it.
//
// The old shape put the check in the handler's own body:
//
//   const data = newEvent.parse(await readBody(c));
//
// which hides two things a reader has to remember: that a throw here becomes a
// refusal through `onError`, and that the shape of `data` was decided somewhere
// far above. `validateJson(newEvent)` says both out loud at the route, and the
// handler that follows can no longer receive an unvalidated body.

declare module "hono" {
  interface ContextVariableMap {
    /** The parsed body, set by `validateJson`. */
    validBody: unknown;
    /** The parsed query string, set by `validateQuery`. */
    validQuery: unknown;
    /** The parsed route parameters, set by `validateParam`. */
    validParam: unknown;
  }
}

/** The request body as JSON, or `{}` when it is not JSON at all. */
async function jsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return {};
  }
}

/**
 * Validates the JSON body against `schema` before the handler runs.
 *
 * A refusal stops here with the platform's own sentence (see `messageFor`), so
 * the same wrong field reads the same way on every endpoint.
 */
export function validateJson<S extends ZodTypeAny>(schema: S): MiddlewareHandler {
  return async (c, next) => {
    const parsed = schema.safeParse(await jsonBody(c));
    if (!parsed.success) return refusalReply(c, parsed.error);
    c.set("validBody", parsed.data);
    await next();
    return undefined;
  };
}

/**
 * Validates the query string against `schema`.
 *
 * Numbers arrive as text in a URL, so list schemas coerce them (`z.coerce`).
 * Without this step `?page=2` reached a handler as the string "2" and paging
 * silently treated every page as the first.
 */
export function validateQuery<S extends ZodTypeAny>(schema: S): MiddlewareHandler {
  return async (c, next) => {
    const parsed = schema.safeParse(c.req.query());
    if (!parsed.success) return refusalReply(c, parsed.error);
    c.set("validQuery", parsed.data);
    await next();
    return undefined;
  };
}

/**
 * Validates the route parameters against `schema`.
 *
 * `/platform/tenants/:id` used to pass `c.req.param("id")` straight into a
 * query. Now `:id` is a named, checked value like any other input.
 */
export function validateParam<S extends ZodTypeAny>(schema: S): MiddlewareHandler {
  return async (c, next) => {
    const parsed = schema.safeParse(c.req.param());
    if (!parsed.success) return refusalReply(c, parsed.error);
    c.set("validParam", parsed.data);
    await next();
    return undefined;
  };
}

/**
 * The validated body, as the type its schema declares.
 *
 * This is the one cast in the API layer, and it is safe by construction: the
 * middleware on the route already parsed the body with exactly this schema, so
 * the value in the context cannot be any other shape. Writing it once here is
 * why handlers can stay free of casts.
 */
export function bodyOf<T>(c: Context): T {
  return c.get("validBody") as T;
}

/** The validated query string, as the type its schema declares. */
export function queryOf<T>(c: Context): T {
  return c.get("validQuery") as T;
}

/** The validated route parameters, as the type its schema declares. */
export function paramOf<T>(c: Context): T {
  return c.get("validParam") as T;
}
