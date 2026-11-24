import apiApp from "../src/api/app";
import { runWithRequest } from "@tanstack/react-start/server";

// Cloudflare Worker entry for the CCOS API (`ccos-api`).
// It serves the same Hono app the app used to serve in-process, so there is one
// set of endpoints and one set of business logic. The framework import below is
// aliased at bundle time to worker/runtime-shim.ts, which holds the request.
export default {
  fetch(request: Request, env: Record<string, unknown>, ctx: ExecutionContext) {
    return runWithRequest(request, () => apiApp.fetch(request, env, ctx));
  },
};
