import { createFileRoute } from "@tanstack/react-router";
import { getTursoStatus } from "@/lib/turso.functions";

export const Route = createFileRoute("/api/turso-status")({
  server: {
    handlers: {
      GET: async () => {
        const status = await getTursoStatus();
        return Response.json(status, { status: status.ok ? 200 : 502 });
      },
    },
  },
});
