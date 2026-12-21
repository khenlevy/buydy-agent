import path from "node:path";
import { agentHome } from "@buydy/se-agent-profile";
import { readJsonRecovered, writeJsonAtomic } from "../store/localJsonStore.js";

/** True when this process was started by `node --test`, so ledgers stay out of the repo log. */
export function runningUnderTest() {
  if (process.env.NODE_TEST_CONTEXT) return true;
  return process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test="));
}

/**
 * Directory for an explicit caller, otherwise the profile log.
 * Under `node --test`, an omitted directory means "do not touch the repo log".
 *
 * @param {string} [dir]
 * @returns {string|null}
 */
export function resolveAgentLogDir(dir) {
  if (dir) return dir;
  if (runningUnderTest()) return null;
  return agentTraderLogDir();
}

/**
 * Profile storage when the launcher set `AGENT_AUDIT_LOG_DIR`, otherwise
 * `<agent home>/logs/agent-trader`. The home is the repo in a checkout and
 * `BUYDY_AGENT_HOME` when installed. The working directory is not consulted.
 *
 * @returns {string}
 */
export function agentTraderLogDir() {
  if (process.env.AGENT_AUDIT_LOG_DIR) return process.env.AGENT_AUDIT_LOG_DIR;
  return path.join(agentHome(), "logs", "agent-trader");
}

/**
 * @param {string} filePath
 * @param {unknown} value
 */
export function writeJsonFileSync(filePath, value) {
  writeJsonAtomic(filePath, value, { keepPrev: true });
}

/**
 * @param {string} filePath
 * @returns {object|null}
 */
export function readJsonFileSync(filePath) {
  const value = readJsonRecovered(filePath);
  return value && typeof value === "object" ? value : null;
}
