import logger from "@buydy/se-logger";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { formatToolLines } from "@buydy/se-agent-gateway";
import { collectTraffic } from "../providers/buydyTraffic.js";
import { screenCoverage } from "../decisions/decisionProblems.js";
import { compactJson } from "../shapers/compactJson.js";
import {
  blockInput,
  errorText,
  screenSymbolsFromResult,
  summarizeBrokerToolResult,
} from "./loopHelpers.js";

function okTrace(tool, input, result, collected, { coverage, durationMs, chars }) {
  return {
    name: tool.name,
    arguments: {
      ...input,
      ...(result?.symbol ? { symbol: result.symbol } : {}),
      ...(result?.outcome ? { outcome: result.outcome } : {}),
    },
    durationMs,
    ok: true,
    chars,
    action: result?.closed ? "close" : null,
    state: result?.outcome || null,
    summary: result?.reason || null,
    resultSummary: summarizeBrokerToolResult(tool.name, result),
    traffic: collected.traffic,
    matchedCount:
      result && Number.isFinite(result.matchedCountAfterFilter)
        ? result.matchedCountAfterFilter
        : undefined,
    listedSymbols: screenSymbolsFromResult(result),
    metricGaps: coverage.gaps.length ? coverage.gaps : undefined,
    metricPresent: coverage.present.length ? coverage.present : undefined,
  };
}

/**
 * Run one tool outside the research gate. The result is compact JSON for the model plus a trace
 * for the audit log. A thrown error becomes an error result; it is never rethrown.
 */
export async function executeToolUse(tool, block, context) {
  const started = Date.now();
  const input = blockInput(block);
  const userId = context?.userId || LOCAL_OWNER_USER_ID;
  try {
    const collected = await collectTraffic(() => tool.execute(input, context));
    const result = collected.result;
    const coverage = screenCoverage(result);
    const durationMs = Date.now() - started;
    const content = compactJson(result, { maxChars: 6_000 });
    logger.business("[agent] tool-ok", {
      userId,
      name: tool.name,
      durationMs,
      chars: content.length,
    });
    return {
      type: "tool_result",
      tool_use_id: block.id,
      content,
      trace: okTrace(tool, input, result, collected, {
        coverage,
        durationMs,
        chars: content.length,
      }),
    };
  } catch (error) {
    const durationMs = Date.now() - started;
    const message = errorText(error);
    logger.business("[agent] tool-error", {
      action: "agentToolFailed",
      reason: "tool_execute_failed",
      userId,
      name: tool.name,
      durationMs,
      error: message,
    });
    return {
      type: "tool_result",
      tool_use_id: block.id,
      is_error: true,
      content: formatToolLines({
        error: message,
        hint: "Fix arguments using the tool schema. Do not retry with the same invalid input.",
      }),
      trace: {
        name: tool.name,
        arguments: input,
        durationMs,
        ok: false,
        error: message,
        traffic: Array.isArray(error?.buydyTraffic) ? error.buydyTraffic : [],
      },
    };
  }
}
