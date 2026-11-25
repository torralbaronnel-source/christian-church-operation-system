import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowUpRight } from "lucide-react";
import { consoleHostName, consoleUrl } from "@/lib/platform-domain";

/**
 * The console's old address.
 *
 * The console used to be a folder inside the product's site (`coss.life/dev`).
 * It now has its own address — `dev.coss.life`, a separate site with its own
 * front page — so this path forwards there and keeps whatever the link carried:
 * the open section, the selected church, the filters. Nothing is rendered as
 * console data here, so a half-forwarded page can never show a stale slice of
 * the console.
 */
export const Route = createFileRoute("/dev")({
  head: () => ({
    meta: [
      { title: `The console has moved to ${consoleHostName()}` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DevForwarder,
});

function DevForwarder() {
  useEffect(() => {
    const search = window.location.search;
    window.location.replace(`${consoleUrl("/console")}${search}`);
  }, []);
  return (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-lg font-semibold text-foreground">
          The console has its own address
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It now opens on {consoleHostName()}, with its own front page. Sending you there…
        </p>
        <a
          href={consoleUrl("/console")}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Continue to {consoleHostName()}
          <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
        </a>
      </div>
    </div>
  );
}
