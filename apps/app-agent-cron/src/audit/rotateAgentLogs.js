import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";

/** Append-only logs with no date in the name (launchd stdout/stderr, gateway, refusals). */
export const ROTATED_AGENT_LOG_FILES = Object.freeze([
  "trader-daemon.stdout.log",
  "trader-daemon.stderr.log",
  "ollama.stdout.log",
  "ollama.stderr.log",
  "ibkr-gateway.stdout.log",
  "ibkr-gateway.stderr.log",
  "buy-refusals.jsonl",
  "seat-changes-shadow.jsonl",
]);

export const AGENT_LOG_ROTATE_EVERY_MS = 24 * 60 * 60 * 1000;
const STATE_FILE = ".log-rotation.json";

function readState(statePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Copy-truncate rotation: once a day each file is copied to `<name>.1`
 * (replacing the previous copy) and emptied in place. The writers (launchd,
 * the gateway JVM) keep their append-mode handle, so nothing restarts. At most
 * about two days of each log stay on disk: the live file and `.1`.
 *
 * @param {{ logDir: string, nowMs?: number, everyMs?: number, files?: readonly string[] }} options
 * @returns {{ rotated: string[] }}
 */
export function rotateAgentLogs({
  logDir,
  nowMs = Date.now(),
  everyMs = AGENT_LOG_ROTATE_EVERY_MS,
  files = ROTATED_AGENT_LOG_FILES,
}) {
  const statePath = path.join(logDir, STATE_FILE);
  const state = readState(statePath);
  const rotated = [];
  for (const name of files) {
    const file = path.join(logDir, name);
    if (!fs.existsSync(file)) continue;
    const last = Date.parse(state[name] || "") || 0;
    if (last && nowMs - last < everyMs) continue;
    try {
      fs.copyFileSync(file, `${file}.1`);
      fs.chmodSync(`${file}.1`, 0o600);
      fs.truncateSync(file, 0);
      state[name] = new Date(nowMs).toISOString();
      rotated.push(name);
    } catch (error) {
      logger.warn("agent log rotation failed; the next sweep retries", {
        action: "agentLogRotateFailed",
        reason: "agent_log_rotate_failed",
        file: name,
        error: error?.message || String(error),
      });
    }
  }
  if (rotated.length) {
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), {
      mode: 0o600,
    });
  }
  return { rotated };
}
