// Seeds the public demo tenant (`demo.coss.life`) with a full church: 50 fake
// members, a finance year with real cash-chain steps, budgets, expenses and
// giving, plus a demo login that anyone can be given.
//
// Why a script and not the console: the demo has to be reproducible. Re-running
// it is safe — every row it makes is either reused or skipped by a fixed id, so
// an operator can top up the demo without duplicating a church.
//
// Usage: node scripts/seed-demo-church.mjs [--reset-people]
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// The server modules read process.env, exactly as the Worker does, so the env
// file is loaded before anything is imported.
const text = readFileSync(".env.txt", "utf8");
for (const line of text.split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#")) continue;
  const at = line.indexOf("=");
  if (at < 1) continue;
  const name = line.slice(0, at).trim();
  const value = line.slice(at + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!(name in process.env)) process.env[name] = value;
}

const outfile = resolve("scripts/.seed-demo.bundle.mjs");
await build({
  entryPoints: [resolve("scripts/seed/demo-seed.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile,
  // node_modules stay as normal imports: the database driver loads a native
  // binary, which cannot be bundled.
  packages: "external",
  alias: {
    "@": resolve("src"),
    // No HTTP request exists in a script, so the framework's request helpers
    // are answered by a small stand-in instead of the real framework entry.
    "@tanstack/react-start/server": resolve("scripts/seed/tanstack-request-shim.mjs"),
  },
  logLevel: "warning",
});

try {
  const mod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const report = await mod.seedDemoChurch({
    resetPeople: process.argv.includes("--reset-people"),
    fresh: process.argv.includes("--fresh"),
  });
  const width = Math.max(...report.map((r) => r.step.length));
  console.log("\n=== Demo church seed ===");
  for (const line of report) {
    console.log(`${line.ok ? "OK  " : "FAIL"} ${line.step.padEnd(width)}  ${line.detail}`);
  }
  const failed = report.filter((r) => !r.ok);
  console.log(`\n${report.length - failed.length}/${report.length} steps ok.`);
  if (failed.length) process.exitCode = 1;
} finally {
  rmSync(outfile, { force: true });
}
