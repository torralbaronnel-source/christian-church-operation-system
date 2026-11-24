// Shared setup for the worker scripts: the Cloudflare CLI's stored OAuth
// credential and the account id (looked up when CF_ACCOUNT_ID is not set).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const configDir = path.join(os.homedir(), "AppData", "Roaming", "xdg.config", "cloudflare", "config");
const configFile = path.join(configDir, "default.json");

export function credential() {
  // The API token in .env.txt is the credential the project already has; the
  // CLI's OAuth login is only a fallback, because it signs out on its own.
  const fromFile = envSettings().CLOUDFLARE_API_TOKEN;
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  if (fromFile) return fromFile;
  if (!fs.existsSync(configFile)) throw new Error("No Cloudflare credential on this PC. Put CLOUDFLARE_API_TOKEN in .env.txt, or run: cf auth login");
  const stored = JSON.parse(fs.readFileSync(configFile, "utf8"));
  const token = stored.oauth_token;
  if (!token) throw new Error("No Cloudflare OAuth token stored. Run: cf auth login");
  return token;
}

export async function accountId(token) {
  // The account id lives in .env.txt as CLOUDFLARE_ACCOUNT_ID, so it is read
  // from there rather than typed into the shell before every deploy.
  if (process.env.CF_ACCOUNT_ID) return process.env.CF_ACCOUNT_ID;
  const fromFile = envSettings().CLOUDFLARE_ACCOUNT_ID;
  if (fromFile) return fromFile;
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json();
  const accounts = body.result ?? [];
  if (accounts.length === 1) return accounts[0].id;
  if (!accounts.length) throw new Error("No Cloudflare account found for this login.");
  throw new Error(`Several Cloudflare accounts found (${accounts.map((a) => a.id).join(", ")}). Set CF_ACCOUNT_ID to the one holding ccos-api.`);
}

/** The settings the API reads, from .env.txt (values are never printed). */
export function envSettings() {
  const env = {};
  for (const line of fs.readFileSync(".env.txt", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/);
    if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}
