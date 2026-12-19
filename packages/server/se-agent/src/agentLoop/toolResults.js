import logger from "@buydy/se-logger";
import { formatToolLines } from "@buydy/se-agent-gateway";
import { trackCallToolStall } from "../decisions/readinessCallTool.js";
import { NON_RETRYABLE_BROKER_TOOLS } from "./loopConstants.js";
import { failureKey } from "./loopHelpers.js";

const IBKR_ERROR = /127\.0\.0\.1:5055|localhost:5055|\bIBKR\b/i;
const DATA_PATH_ERROR =
  /fetch failed|ECONNREFUSED|ECONNRESET|EAI_AGAIN|socket hang up|127\.0\.0\.1:27017|127\.0\.0\.1:3001/i;

/** Save shown receipts, audit every trace, and remember failures so they are not retried. */
export async function recordToolResults(run, results) {
  for (const result of results) {
    if (result.progress && run.researchStore?.noteShown) {
      await run.researchStore.noteShown(result.progress);
    }
    if (result.trace) {
      run.toolCalls.push(result.trace);
      if (result.trace.ok === false && result.trace.error && result.trace.action !== "blocked") {
        run.failedThisPass.set(
          failureKey(result.trace.name, result.trace.arguments),
          result.trace.error
        );
      }
      run.opts.onTool?.(result.trace);
    }
  }
}

/**
 * Results that failed on the Buydy data tunnel (Mongo / stocks API).
 * Never treat broker/order tool errors or IBKR port 5055 errors as data-tunnel reconnect retries!
 */
function dataPathFailures(results) {
  return results.filter((result) => {
    const toolName = String(result.trace?.name || "");
    if (NON_RETRYABLE_BROKER_TOOLS.has(toolName)) return false;
    const errText = String(result.trace?.error || "");
    if (IBKR_ERROR.test(errText)) return false;
    return DATA_PATH_ERROR.test(errText);
  });
}

async function reconnectDataPath(opts) {
  if (typeof opts.reconnectDataPath !== "function") return false;
  try {
    const report = await opts.reconnectDataPath();
    return Boolean(report?.mongoTunnel?.listening && report?.apiTunnel?.listening);
  } catch {
    // A failed reconnect is the same as a tunnel that stayed down: the pass stops below.
    return false;
  }
}

/**
 * After a data-tunnel failure, reconnect once. Restored: the failed calls may run again.
 * Still down: the pass stops before any order. Returns true when the run must stop.
 */
export async function recoverDataPath(run, results) {
  const failures = dataPathFailures(results);
  if (!failures.length) return false;
  if (!(await reconnectDataPath(run.opts))) {
    run.finalText =
      "Buydy is unreachable. The data tunnel is down, so this pass stopped before an order.";
    run.stopReason = "data_path_down";
    run.dataPathDown = true;
    return true;
  }
  for (const result of failures) {
    run.failedThisPass.delete(failureKey(result.trace?.name, result.trace?.arguments));
    result.content = formatToolLines({
      error: result.trace?.error,
      tunnelRestored: true,
      hint: "The data tunnel is back. Call this same tool once more. Do not switch tools.",
    });
  }
  return false;
}

/**
 * Count identical CALL_TOOL replies that produced no tool receipt. Returns true when the
 * stall limit is hit; the caller reports it and stops.
 */
export function callToolStalled(run, decision, text, toolReceipt) {
  if (!(decision?.ok && decision?.action === "CALL_TOOL")) return false;
  run.callToolStall = trackCallToolStall(run.callToolStall, text, toolReceipt);
  return run.callToolStall.shouldBreak;
}

export function hasToolReceipt(results) {
  return results.some(
    (result) =>
      result.trace &&
      result.trace.ok !== false &&
      result.trace.action !== "blocked" &&
      result.trace.action !== "failed"
  );
}

/** Audit a CALL_TOOL mask stall and stop the pass. */
export async function reportCallToolMaskStall(run) {
  const { pass, opts, callToolStall } = run;
  const readinessSym = pass.readinessSymbol ? String(pass.readinessSymbol).toUpperCase() : null;
  logger.error("[agent] call_tool_mask_stall", {
    symbol: readinessSym,
    missingReadinessMask: Boolean(readinessSym),
    callToolStallCount: callToolStall.count,
  });
  await opts.onOpenMarketBuy?.({
    symbol: readinessSym,
    placed: false,
    reason: "call_tool_mask_stall",
    missingReadinessMask: Boolean(readinessSym),
    callToolStallCount: callToolStall.count,
    readinessSymbol: readinessSym,
    waiting: [],
    due: [],
  });
  run.finalText = `Stopped: ${callToolStall.count} identical CALL_TOOL replies with no tool execution.`;
  run.stopReason = "call_tool_mask_stall";
}

/** The next user message: the tool results without the controller-only fields. */
export function toolResultMessage(results) {
  return {
    role: "user",
    content: results.map(
      ({ trace: _trace, progress: _progress, endPass: _endPass, ...block }) => block
    ),
  };
}
