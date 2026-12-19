import fs from "node:fs";
import path from "node:path";

/** True when this process was started by `node --test`, so ledgers stay out of the repo log. */
export function runningUnderTest() {
  if (process.env.NODE_TEST_CONTEXT) return true;
  return process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test="));
}

/**
 * Directory for an explicit caller, otherwise the repo log.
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
 * Repo `logs/agent-trader`, or `AGENT_AUDIT_LOG_DIR` when a test points elsewhere.
 *
 * @returns {string}
 */
export function agentTraderLogDir() {
  if (process.env.AGENT_AUDIT_LOG_DIR) return process.env.AGENT_AUDIT_LOG_DIR;
  let dir = path.resolve(process.cwd());
  for (let i = 0; i < 6; i += 1) {
    const candidate = path.join(dir, "logs", "agent-trader");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(process.cwd(), "logs", "agent-trader");
}

/**
 * @param {string} filePath
 * @param {unknown} value
 */
export function writeJsonFileSync(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, filePath);
}

/**
 * @param {string} filePath
 * @returns {object|null}
 */
export function readJsonFileSync(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}
