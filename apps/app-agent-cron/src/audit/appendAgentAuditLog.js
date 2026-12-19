import { agentTraderLogDir } from "@buydy/se-agent";
import logger from "@buydy/se-logger";
import { appendAgentLogLine } from "./agentFileSink.js";
import { ensureTraceUi } from "../traceUi.js";

const MESSAGES = {
  cycle_start: "agent-trader cycle started",
  llm: "agent-trader llm",
  tool: "agent-trader tool",
  cycle: "agent-trader cycle done",
  cycle_failed: "agent-trader cycle failed",
  policy: "agent-trader policy",
  open_market_buy: "agent-trader open-market buy",
  open_market_sell: "agent-trader open-market sell",
  live_shock: "agent-trader live shock",
  index_load: "agent-trader index load",
  persist: "agent-trader persist",
  book_integrity: "agent-trader book integrity",
};

/**
 * Tee one trader event through se-logger (stdout) and the shared daily file sink.
 * The file is `agent-trader-YYYY-MM-DD.log` with `{ time, level, message, meta }`.
 * Files outside `AGENT_LOG_MAX_DAY_FILES` (default 14) are deleted, including legacy `.ndjson`.
 *
 * @param {Object} entry
 * @param {{ logDir?: string }} [options]
 */
export function appendAgentAuditLog(entry, options = {}) {
  const kind = entry?.kind || "cycle";
  const message = MESSAGES[kind] || "agent-trader event";
  const meta = { ...entry, kind };
  if (kind === "tool" && entry?.name) meta.tool = entry.name;

  logger.business(message, meta);
  appendAgentLogLine("business", message, meta);

  const logDir = options.logDir || agentTraderLogDir();
  ensureTraceUi();
  return logDir;
}
