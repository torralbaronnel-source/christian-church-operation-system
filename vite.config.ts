// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // The platform's own domain. Everything that hangs off it — a church's free
  // `<slug>.<domain>` address and the `edge.<domain>` DNS target — is derived
  // from this one value in src/lib/platform-domain.ts. Set PLATFORM_DOMAIN (or
  // VITE_PLATFORM_DOMAIN) to the live domain when the app is deployed.
  vite: {
    define: {
      "import.meta.env.VITE_PLATFORM_DOMAIN": JSON.stringify(
        process.env["PLATFORM_DOMAIN"] ?? process.env["VITE_PLATFORM_DOMAIN"] ?? "coss.life",
      ),
      // The API runs as the ccos-api worker behind the platform's own domain, so
      // the browser calls `api.coss.life` — same site as the church pages, which
      // keeps the session cookie first-party instead of a blocked third-party one.
      "import.meta.env.VITE_API_BASE": JSON.stringify(
        process.env["API_BASE"] ?? process.env["VITE_API_BASE"] ?? "https://api.coss.life",
      ),
    },
  },
});
