/**
 * Where the agent keeps its config and data: the agent home.
 *
 * - Source checkout (today): the repo root. `.env.dev` / `.env.production` sit there and data
 *   is under `logs/agent-trader/<profile>`.
 * - Installed (later): `BUYDY_AGENT_HOME`, default `~/Library/Application Support/Buydy/agent`,
 *   with the same layout inside. Nothing else in the agent computes a repo root.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { customerDataHome } from "./customerInstallPaths.js";

/** The repo root when this package runs from a checkout (packages/server/se-agent-profile/src). */
const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

export const INSTALLED_AGENT_HOME = customerDataHome();

/** True for the monorepo checkout this code runs from. */
export function isSourceCheckout(root) {
  return path.resolve(root) === SOURCE_ROOT;
}

/** True when the code runs from the Buydy monorepo, not from an installed package. */
export function runningFromSource(fsImpl = fs) {
  return fsImpl.existsSync(path.join(SOURCE_ROOT, "apps", "app-agent-cron", "package.json"));
}

/**
 * @param {Record<string, string|undefined>} [env]
 * @returns {string} absolute agent home
 */
export function agentHome(env = process.env, fsImpl = fs) {
  const explicit = String(env?.BUYDY_AGENT_HOME || "").trim();
  if (explicit) return path.resolve(explicit);
  return runningFromSource(fsImpl) ? SOURCE_ROOT : INSTALLED_AGENT_HOME;
}

/** An env file of the agent home (`.env.dev` / `.env.production`). */
export function agentEnvFilePath(name, env = process.env) {
  return path.join(agentHome(env), name);
}
