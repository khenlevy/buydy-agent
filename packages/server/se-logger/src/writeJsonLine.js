import { formatMessage } from "./formatMessage.js";

const ENABLE_DEBUG = process.env.DEBUG_MODE === "true";

/**
 * Pretty terminal lines when `BU_LOG_TERMINAL_PRETTY=true` (dv-cd release bootstrap sets this if unset).
 * Containers/prod: leave unset or `false` → NDJSON on stdout.
 * Explicit `BU_LOG_TERMINAL_PRETTY=false` keeps NDJSON locally too (pipelines).
 */
export function isTerminalPrettyLogging() {
  return process.env.BU_LOG_TERMINAL_PRETTY === "true";
}

/**
 * JSON line to stdout, or readable lines when pretty mode is on.
 * @param {string} level
 * @param {string} message
 * @param {*} [meta]
 */
export function writeJsonLine(level, message, meta) {
  if (level === "debug" && !ENABLE_DEBUG) return;

  const time = new Date().toISOString();
  const formatted = formatMessage(level, message, meta);

  if (isTerminalPrettyLogging()) {
    const line = `[${time}] [${level}] ${formatted}\n`;
    const useStderr = level === "warn" || level === "error";
    (useStderr ? process.stderr : process.stdout).write(line);
    return;
  }

  process.stdout.write(JSON.stringify({ time, level, message: formatted }) + "\n");
}

export function isDebugEnabled() {
  return ENABLE_DEBUG;
}
