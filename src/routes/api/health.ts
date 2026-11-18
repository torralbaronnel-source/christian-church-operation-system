import { createFileRoute } from "@tanstack/react-router";
import { checkHealth } from "@/lib/health.server";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const health = await checkHealth();
        return Response.json(health, { status: health.status === "ok" ? 200 : 503 });
      },
    },
  },
});
