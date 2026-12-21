import fs from "node:fs";
import { agentEnvFilePath } from "./agentHome.js";
import { ensureCustomerProfile } from "./agentProfiles.js";

/** Parse a simple KEY=VALUE env file. Missing files are {}. */
export function parseSimpleDotEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf8");
  const out = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/**
 * Load the customer `.env` into `env` without overriding keys the launcher already set.
 * Owner mode is refused: that path stays on the launchd scripts.
 */
export function loadCustomerEnv(env = process.env) {
  const fileEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
  for (const [key, value] of Object.entries(fileEnv)) {
    if (!env[key]) env[key] = value;
  }
  if (
    String(env.AGENT_DEPLOY_MODE || "")
      .trim()
      .toLowerCase() === "owner"
  ) {
    throw new Error("The customer supervisor refuses AGENT_DEPLOY_MODE=owner.");
  }
  env.AGENT_DEPLOY_MODE = "customer";
  ensureCustomerProfile(env);
  if (!env.NODE_ENV) env.NODE_ENV = "production";
  if (!String(env.STOCKS_API_URL || "").trim()) env.STOCKS_API_URL = "https://app.buydy.co";
  if (!String(env.STOCKS_WEB_URL || "").trim()) env.STOCKS_WEB_URL = "https://app.buydy.co";
  return env;
}
