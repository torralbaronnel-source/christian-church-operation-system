import { defineConfig } from "drizzle-kit";

// Drizzle Kit config: generates migrations from src/lib/schema.ts and pushes
// them to the CCOS Turso database. Credentials come from the environment
// (URL_DATABASE / TORSO_DATABASE_TOKEN), never from this file.
const rawUrl = process.env["URL_DATABASE"] ?? process.env["TURSO_DATABASE_URL"];
const authToken = process.env["TORSO_DATABASE_TOKEN"] ?? process.env["TURSO_AUTH_TOKEN"];

if (!rawUrl || !authToken) {
  throw new Error("Turso credentials are not configured (URL_DATABASE / TORSO_DATABASE_TOKEN).");
}

export default defineConfig({
  dialect: "turso",
  schema: "./src/lib/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: rawUrl, authToken },
});
