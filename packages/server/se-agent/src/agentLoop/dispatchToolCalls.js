import { CODE_BRIEFING_DEFERRAL_REASON } from "../research/controller/closeResearch.js";
import { formatToolLines } from "@buydy/se-agent-gateway";
import { isGuardedResearchTool } from "../research/researchCase.js";
import { handleToolCall } from "../agent/toolGateway.js";
import { collectTraffic } from "../providers/buydyTraffic.js";
import { executeToolUse } from "./executeToolUse.js";
import { clearScreenDeliveries } from "./rollWindow.js";
import { BLOCKED_UNTIL_RESEARCH, READINESS_CLEARING_TOOLS } from "./loopConstants.js";
import {
  blockInput,
  emptyScreenFollowUp,
  failureKey,
  orderBlockReason,
  screenQueryKey,
} from "./loopHelpers.js";

function errorResult(block, content, trace) {
  return {
    type: "tool_result",
    tool_use_id: block.id,
    is_error: true,
    content,
    trace,
  };
}

function unknownToolResult(block) {
  return errorResult(block, formatToolLines({ error: `Unknown tool: ${block.name}` }), {
    name: block.name,
    arguments: block.input || {},
    durationMs: 0,
    ok: false,
    error: "unknown_tool",
  });
}

/** The same tool with the same input already failed this pass: refuse it without a call. */
function priorFailureResult(run, tool, block, callInput) {
  const priorFailure = run.failedThisPass.get(failureKey(tool.name, callInput));
  if (!priorFailure) return null;
  return errorResult(
    block,
    formatToolLines({
      error: priorFailure,
      alreadyFailed: true,
      hint: "This call already failed in this pass. Do not retry it. Close the case or call a different tool.",
    }),
    {
      name: tool.name,
      arguments: callInput,
      durationMs: 0,
      ok: false,
      action: "blocked",
      error: priorFailure,
      summary: "Already failed this pass",
    }
  );
}

const BRIEFING_REJECTION = /^(BRIEFING_GAP|BRIEFING_CONTRADICTION)\b/;

/** The symbol a failed close was sent for, read back from its failure key. */
function failedCloseSymbol(key, toolName) {
  try {
    const input = JSON.parse(key.slice(toolName.length + 1));
    return String(input?.symbol || "").toUpperCase() || null;
  } catch {
    return null;
  }
}

/** A close for this symbol already failed this pass on its briefing, whatever its wording. */
function hasBriefingRejection(run, toolName, symbol) {
  for (const [key, error] of run.failedThisPass || []) {
    if (!key.startsWith(`${toolName}:`) || !BRIEFING_REJECTION.test(String(error))) continue;
    const failed = failedCloseSymbol(key, toolName);
    if (!symbol || !failed || failed === symbol) return true;
  }
  return false;
}

/**
 * A close for this case already failed this pass on its briefing. A local model cannot always
 * fit every Gap phrase into the capped close fields: on 2026-12-09 BCP.LS resent the identical
 * close 13 times, then (once identical repeats were caught) reworded it 5 times, tripping
 * tool_failure_rate both times. The second close attempt after a briefing rejection, reworded
 * or not, becomes a code deferral: the case moves on, its reason says why, the scan counts it.
 */
export function briefingDeferralBlock(run, tool, block, callInput, openCase = null) {
  if (tool.name !== "close_research_case") return block;
  const symbol = String(callInput.symbol || openCase?.symbol || "").toUpperCase() || null;
  if (!hasBriefingRejection(run, tool.name, symbol)) return block;
  return {
    ...block,
    input: {
      outcome: "DEFERRED",
      reason: CODE_BRIEFING_DEFERRAL_REASON,
      ...(callInput.symbol ? { symbol: callInput.symbol } : {}),
    },
  };
}

/** Without a research store, an identical stock screen is answered from this pass's memory. */
function repeatedScreenResult(run, tool, block) {
  if (tool.name !== "screen_stocks_heatmap" || run.researchStore) return null;
  const screenInput = blockInput(block);
  const prior = run.stockScreens.find((row) => row.key === screenQueryKey(screenInput));
  if (!prior) return null;
  return {
    type: "tool_result",
    tool_use_id: block.id,
    content: formatToolLines({
      alreadyRan: true,
      viewId: screenInput.viewId || null,
      matchedCountAfterFilter: prior.matched,
      symbols: prior.symbols || [],
      hint: "This exact screen already ran in this pass. Use a symbol from it, or call again with a different viewId or different filters.",
    }),
    trace: {
      name: tool.name,
      arguments: screenInput,
      durationMs: 0,
      ok: true,
      matchedCount: prior.matched,
    },
  };
}

/** The board for the order gate: the latest `readBoard()`, else the seated board. */
function currentBoard(run) {
  let board = run.researchSession.tablePeers || [];
  if (typeof run.opts.readBoard === "function") {
    try {
      const fresh = run.opts.readBoard();
      if (Array.isArray(fresh)) board = fresh;
    } catch {
      /* the seated board from the start of the cycle still applies */
    }
  }
  return board;
}

/**
 * Order and assessment tools wait for research: a non-empty screen, a closed case (unless the
 * name is ready on an open market), the account, and the session.
 */
function orderGateResult(run, tool, block, callInput, openCase) {
  if (!BLOCKED_UNTIL_RESEARCH.has(tool.name)) return null;
  const followUp = emptyScreenFollowUp(run.stockScreens);
  // record_order_intent is not in BLOCKED_UNTIL_RESEARCH, so this repeat guard cannot fire today.
  const repeatIntent = tool.name === "record_order_intent" && run.intentCount >= 1;
  const orderSymbol = callInput.buydySymbol || callInput.symbol;
  const orderReason = orderBlockReason(run.researchSeen, openCase, orderSymbol, currentBoard(run));
  if (!repeatIntent && !followUp && !orderReason) return null;
  const error = repeatIntent
    ? "one_intent_already_recorded"
    : followUp
      ? "ask_another_question"
      : "research_required";
  return errorResult(
    block,
    formatToolLines({
      error,
      hint: repeatIntent
        ? "One order intent is already recorded. Write the final summary and stop."
        : followUp || orderReason,
    }),
    {
      name: tool.name,
      arguments: blockInput(block),
      durationMs: 0,
      ok: false,
      error,
      summary: followUp || orderReason || null,
    }
  );
}

function repeatedEvidenceResult(run, tool, block, screenInput, handled, started) {
  const state = handled.details?.state || null;
  if (!run.pass.untilStop) {
    run.repeatedEvidence = handled;
    return {
      endPass: handled,
      type: "tool_result",
      tool_use_id: block.id,
      content: formatToolLines({
        ended: true,
        reason: "REPEATED_EVIDENCE",
        summary: handled.details?.summary || null,
      }),
      trace: {
        name: tool.name,
        arguments: screenInput,
        durationMs: Date.now() - started,
        ok: true,
        action: "end_pass",
        state,
        summary: "Same saved evidence was requested again",
      },
    };
  }
  return {
    type: "tool_result",
    tool_use_id: block.id,
    content: formatToolLines({
      alreadySaved: true,
      summary:
        handled.details?.summary ||
        "That evidence is already saved. The run stays open. Continue the open case.",
    }),
    trace: {
      name: tool.name,
      arguments: screenInput,
      durationMs: Date.now() - started,
      ok: true,
      action: "saved",
      state,
      summary: "Same saved evidence was requested again. The run stays open.",
    },
  };
}

function gatedResult(run, tool, block, screenInput, gated, started, traffic) {
  const content = gated.content || {};
  const action = content.blocked
    ? "blocked"
    : gated.cached
      ? "saved"
      : gated.error
        ? "failed"
        : "fetched";
  run.researchSeen.add(tool.name);
  // The gate named the name it wants next: the controller researches it on the next turn.
  if (content.blocked && content.next) run.gateRedirect = String(content.next).toUpperCase();
  else if (gated.executed) run.gateRedirect = null;
  if (content.blocked && content.nextTool) run.gateTool = String(content.nextTool);
  else if (gated.executed && tool.name === run.gateTool) run.gateTool = null;
  if (gated.executed && tool.name === "screen_stocks_heatmap") run.gateScreens = 0;
  if (tool.name === "screen_stocks_heatmap" && gated.executed) {
    run.stockScreens.push({
      key: screenQueryKey(screenInput),
      matched: Number(content.symbols?.length) || 0,
      symbols: Array.isArray(content.symbols) ? content.symbols.slice(0, 8) : [],
      symbolsBySector: gated.symbolsBySector || null,
      partial: Boolean(content.poolPartial),
    });
  }
  return {
    type: "tool_result",
    tool_use_id: block.id,
    content: formatToolLines(content),
    progress: gated.progress || null,
    trace: {
      name: tool.name,
      arguments: screenInput,
      durationMs: Date.now() - started,
      ok: !gated.error && action !== "failed",
      error: gated.error || null,
      action,
      state: content.state || null,
      summary: content.summary || null,
      matchedCount: content.symbols?.length,
      metricGaps: Array.isArray(gated.metricGaps) ? gated.metricGaps : undefined,
      metricPresent: Array.isArray(gated.metricPresent) ? gated.metricPresent : undefined,
      traffic,
    },
  };
}

/** A research tool goes through the case gate (saved evidence, step order, repeats). */
function runGuardedResearchTool(run, tool, block) {
  const screenInput = blockInput(block);
  const started = Date.now();
  let traffic = [];
  return handleToolCall({
    store: run.researchStore,
    name: tool.name,
    input: screenInput,
    now: new Date(),
    pass: run.pass,
    execute: async () => {
      try {
        const collected = await collectTraffic(() =>
          tool.execute(screenInput, run.researchSession)
        );
        traffic = collected.traffic;
        return collected.result;
      } catch (error) {
        traffic = Array.isArray(error?.buydyTraffic) ? error.buydyTraffic : traffic;
        throw error;
      }
    },
  }).then((handled) =>
    handled.action === "END_PASS"
      ? repeatedEvidenceResult(run, tool, block, screenInput, handled, started)
      : gatedResult(run, tool, block, screenInput, handled, started, traffic)
  );
}

/** Bookkeeping after a direct tool call succeeded. */
function noteDirectToolSuccess(run, tool, block, result) {
  run.researchSeen.add(tool.name);
  if (tool.name === "screen_stocks_heatmap") {
    run.stockScreens.push({
      key: screenQueryKey(blockInput(block)),
      matched: Number(result.trace.matchedCount) || 0,
      symbols: Array.isArray(result.trace.listedSymbols)
        ? result.trace.listedSymbols.slice(0, 8)
        : [],
      partial: Boolean(result.trace.poolPartial || result.output?.poolPartial),
    });
  }
  if (tool.name === "close_research_case") {
    let parsedClose = null;
    try {
      parsedClose = JSON.parse(result.content);
    } catch {
      // A non-JSON close receipt carries no nextSymbol; keep the screens.
      parsedClose = null;
    }
    if (parsedClose && !parsedClose.nextSymbol) {
      clearScreenDeliveries(run);
    }
  }
  if (READINESS_CLEARING_TOOLS.has(tool.name) && run.pass.readinessSymbol) {
    run.pass.readinessSymbol = null;
  }
  if (tool.name === "record_order_intent" && !run.untilStop) run.intentCount += 1;
}

function runDirectTool(run, tool, block) {
  return executeToolUse(tool, block, run.researchSession).then((result) => {
    if (result.trace?.ok !== false) noteDirectToolSuccess(run, tool, block, result);
    return result;
  });
}

/**
 * Route one tool_use block. Refusals answer synchronously; research tools go through the case
 * gate; everything else runs directly. Never awaits before starting the call, so blocks of one
 * reply start in order.
 */
export function dispatchToolBlock(run, sentBlock, openCase) {
  const tool = run.tools.find((candidate) => candidate.name === sentBlock.name);
  if (!tool) return Promise.resolve(unknownToolResult(sentBlock));
  const block = briefingDeferralBlock(run, tool, sentBlock, blockInput(sentBlock), openCase);
  const callInput = blockInput(block);
  const refusal =
    priorFailureResult(run, tool, block, callInput) ||
    repeatedScreenResult(run, tool, block) ||
    orderGateResult(run, tool, block, callInput, openCase);
  if (refusal) return Promise.resolve(refusal);
  if (run.researchStore && isGuardedResearchTool(tool.name)) {
    return runGuardedResearchTool(run, tool, block);
  }
  return runDirectTool(run, tool, block);
}
