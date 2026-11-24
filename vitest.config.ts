import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // The API modules read the incoming request through the framework's
      // helpers (cookie, headers, request). Tests therefore resolve the same
      // import to the worker's stand-in, so a guard reads the request the way it
      // will on `ccos-api` — and `platform-staff.test.ts` mocks that one module.
      "@tanstack/react-start/server": path.resolve(__dirname, "./worker/runtime-shim.ts"),
    },
  },
});
