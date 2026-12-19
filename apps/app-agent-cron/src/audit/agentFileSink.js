import { agentTraderLogDir } from "@buydy/se-agent";
import { createDailyJsonFileSink } from "@buydy/se-logger";

/** Two weeks of daily files, so `yarn heal:scan` can read back across a full trading fortnight. */
const DEFAULT_MAX_DAY_FILES = 14;

function maxDayFilesToKeep() {
  const raw = process.env.AGENT_LOG_MAX_DAY_FILES?.trim();
  if (!raw) return DEFAULT_MAX_DAY_FILES;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MAX_DAY_FILES;
  return Math.min(n, 365);
}

function maxFileBytes() {
  const raw = process.env.AGENT_LOG_MAX_FILE_BYTES?.trim();
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/** Same daily NDJSON sink as disclosure. Legacy `.ndjson` files share the keep window. */
const sink = createDailyJsonFileSink({
  filePrefix: "agent-trader",
  extension: ".log",
  extraPrunePatterns: [/^agent-trader-\d{4}-\d{2}-\d{2}\.ndjson$/],
  resolveDir: () => agentTraderLogDir(),
  resolveMaxDayFiles: maxDayFilesToKeep,
  resolveMaxFileBytes: maxFileBytes,
});

/**
 * @param {string} level
 * @param {string} message
 * @param {*} [meta]
 */
export function appendAgentLogLine(level, message, meta) {
  sink.appendLine(level, message, meta);
}
