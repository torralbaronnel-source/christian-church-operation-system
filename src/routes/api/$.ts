import { createFileRoute } from "@tanstack/react-router";
import apiApp from "@/api/app";

// Thin adapter: every /api/* request is handed to the Hono app, which owns
// the endpoints and the business logic behind them.
export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      GET: ({ request }) => apiApp.fetch(request),
      POST: ({ request }) => apiApp.fetch(request),
      PUT: ({ request }) => apiApp.fetch(request),
      PATCH: ({ request }) => apiApp.fetch(request),
      DELETE: ({ request }) => apiApp.fetch(request),
    },
  },
});
