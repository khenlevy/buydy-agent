import logger from "@buydy/se-logger";
import { CLOSE_GUARD_WAIT_MS } from "./loopConstants.js";
import { closeGuardWhenNoMarketCanProceed, failureKey, waitMs } from "./loopHelpers.js";
import { syncLiveExchangeClock } from "./exchangeClock.js";
import { settleOpenMarketBuys } from "./openMarketSettle.js";
import { clearScreenDeliveries, rollWindow } from "./rollWindow.js";
import { hasNextBootstrapView, screenedSymbols } from "./bootstrapScreen.js";
import {
  acceptModelReply,
  planReplyBudget,
  prepareModelCall,
  requestModelReply,
  TURN,
} from "./modelTurn.js";
import { fingerprint, hasOpenStockExchange } from "../research/researchCase.js";
import { onFullExchange, screenSectorRows } from "../research/controller/screenCursor.js";
import { unbuyableSymbols } from "../decisions/unbuyable.js";
import { unbuyableNow } from "../research/case/walk/screenWalk.js";
import { isClosedForResearch, optionalCall } from "../research/controller/storeOps.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { passSlotExclusions, researchTarget } from "../agent/gateway/gatewayRules.js";
import { applyTraderTurn, fillInjectedInput, traderStep } from "./traderTurn.js";
import { closedCaseThisRound, planAutoStep, resetCaseTranscript } from "./autoResearchStep.js";
import { dispatchToolBlock } from "./dispatchToolCalls.js";
import {
  callToolStalled,
  hasToolReceipt,
  recordToolResults,
  recoverDataPath,
  reportCallToolMaskStall,
  toolResultMessage,
} from "./toolResults.js";

/** Under run-until-stop a quota rolls the window; otherwise it stops the run with `text`. */
async function quotaReached(run, windowReason, text, stopReason) {
  if (run.untilStop && !run.aborted()) {
    await rollWindow(run, windowReason);
    return TURN.NEXT;
  }
  run.finalText = text;
  run.stopReason = stopReason;
  return TURN.STOP;
}

/** Tool-call and token quotas, checked before any tool of this reply runs. */
async function checkQuotas(run, blockCount) {
  const { quotas, context, usage } = run;
  if (run.toolCalls.length + blockCount > quotas.maxToolCallsPerRun) {
    return quotaReached(
      run,
      "tool_window",
      `Stopped: tool call quota (${quotas.maxToolCallsPerRun}) reached for user ${context.userId}.`,
      "quota_tool_calls_exceeded"
    );
  }
  if (usage.inputTokens + usage.outputTokens > quotas.maxTokensPerRun) {
    return quotaReached(
      run,
      "token_window",
      `Stopped: token quota (${quotas.maxTokensPerRun}) reached for user ${context.userId}.`,
      "quota_tokens_exceeded"
    );
  }
  return null;
}

/** A reply with no tool call: count a CALL_TOOL stall, keep a run-until-stop open, else finish. */
async function handleNoToolReply(run, response, decision, machine = null) {
  if (callToolStalled(run, decision, response.text, false)) {
    await reportCallToolMaskStall(run);
    return TURN.STOP;
  }
  if (run.untilStop && !run.aborted()) {
    run.messages.push({
      role: "user",
      content: machine?.symbol
        ? "The run is still open. Continue with one tool call on the open case. Do not end the run."
        : "The run is still open. Screen or deep-dive the next fresh candidate. Do not end the run.",
    });
    return TURN.NEXT;
  }
  run.finalText = response.text;
  return TURN.STOP;
}

/** Run this reply's tools, record them, and recover the data tunnel if it dropped. */
async function runReplyTools(run, response, decision) {
  const openCase = run.researchStore?.getOpenCase ? await run.researchStore.getOpenCase() : null;
  const results = await Promise.all(
    response.toolUseBlocks.map((block) => dispatchToolBlock(run, block, openCase))
  );
  await recordToolResults(run, results);
  run.lastRoundHadReceipt = hasToolReceipt(results);
  if (await recoverDataPath(run, results)) return TURN.STOP;
  if (run.repeatedEvidence) return TURN.STOP;
  if (callToolStalled(run, decision, response.text, hasToolReceipt(results))) {
    await reportCallToolMaskStall(run);
    return TURN.STOP;
  }
  run.messages.push(toolResultMessage(results));
  if (closedCaseThisRound(results)) resetCaseTranscript(run);
  return null;
}

/**
 * Run a step code already chose, with no model call: the tool goes on the transcript as an
 * assistant tool_use, then runs through the same dispatch, quotas, and tunnel recovery.
 */
async function runAutoStep(run, step) {
  const block = {
    type: "tool_use",
    id: `auto_${run.iterations}`,
    name: step.tool,
    input: { ...(step.input || {}) },
  };
  run.messages.push({ role: "assistant", content: [block] });
  run.opts.onLlm?.({
    phase: "auto",
    iteration: run.iterations,
    tool: step.tool,
    reason: step.reason,
  });
  const response = { text: "", toolUseBlocks: [block] };
  run.lastRoundHadReceipt = false;
  const control = (await checkQuotas(run, 1)) ?? (await runReplyTools(run, response, null));
  // A step that produced nothing goes back to the model, which is paced and stall-guarded:
  // code alone would retry a failing tool without pause.
  if (!run.lastRoundHadReceipt) run.autoPaused = true;
  return control;
}

export async function nextFreshWalkFallback(run, visitedSet, now) {
  const candidates = screenedSymbols(run);
  if (!candidates.length) return null;
  const liveMarket = Boolean(run.pass?.untilStop && hasOpenStockExchange(now));
  const screen = await optionalCall(run.researchStore, "latestFreshScreen", now);
  if (liveMarket && typeof run.researchStore?.latestFreshScreen === "function" && !screen) {
    return null;
  }
  // Leads also come from this run's own screens and the market walk, which the one saved
  // screen read back does not cover.
  const sectorRows = [
    ...screenSectorRows(screen),
    ...(run.stockScreens || []).flatMap(screenSectorRows),
    ...(run.market?.screenCache?.rows || []),
  ];
  const neverBought = unbuyableSymbols(sectorRows, run.pass);
  const unbuyable = unbuyableNow(now);
  const slotSet = new Set(
    passSlotExclusions(run.pass)
      .map((item) => String(item || "").toUpperCase())
      .filter(Boolean)
  );
  const blocked = await optionalCall(run.researchStore, "cooldownMap", now);
  for (const raw of candidates) {
    const sym = String(raw || "").toUpperCase();
    if (!sym || visitedSet.has(sym) || slotSet.has(sym)) continue;
    if (unbuyable(sym)) continue;
    if (neverBought.has(sym) || onFullExchange(sym, run.pass?.fullExchanges, now)) continue;
    if (
      run.pass?.delivered?.has(fingerprint("get_company_deep_dive", { symbols: [raw] })) ||
      run.pass?.delivered?.has(fingerprint("get_company_deep_dive", { symbols: [sym] }))
    ) {
      continue;
    }
    if (liveMarket) {
      const sess = symbolExchangeSession(sym, now);
      if (!sess.known || sess.isOpen !== true) continue;
    }
    if (await isClosedForResearch(run.researchStore, blocked, sym, now)) continue;
    return sym;
  }
  return null;
}

/** The research store's next fresh name, for the bootstrap deep dive after a case closed. */
async function nextFreshTarget(run) {
  if (!run.researchStore || run.pass?.readinessSymbol) return null;
  try {
    const now = new Date();
    const visited = [...(run.bootstrapDeepDives || [])];
    const { next } = await researchTarget(run.researchStore, run.pass, visited, now);
    if (next) return next;
    const visitedSet = new Set(visited.map((item) => String(item || "").toUpperCase()));
    return await nextFreshWalkFallback(run, visitedSet, now);
  } catch (error) {
    logger.warn("[agent] next research target unavailable", {
      action: "nextResearchTarget",
      reason: "research_store_read_failed",
      error: error?.message || String(error),
    });
    return null;
  }
}

/** Attach synthesized tool_use blocks to the assistant turn so Ollama sees paired tool_calls + tool_name. */
function syncAssistantToolBlocks(run, response) {
  if (!Array.isArray(response?.toolUseBlocks) || !response.toolUseBlocks.length) return;
  const last = run.messages[run.messages.length - 1];
  if (!last || last.role !== "assistant") return;
  const base = Array.isArray(last.content)
    ? last.content.filter((b) => b?.type !== "tool_use")
    : typeof last.content === "string" && last.content
      ? [{ type: "text", text: last.content }]
      : [];
  last.content = [...base, ...response.toolUseBlocks];
}

/** The trader step for this iteration (null outside the trader machine). */
async function resolveMachine(run) {
  const stepOpts = run.preparedSymbolConsumed ? { ...run.opts, preparedSymbol: null } : run.opts;
  let machine =
    run.opts.traderMachine === true ? await traderStep(run.researchStore, stepOpts) : null;
  if (machine?.prepared && run.opts?.preparedSymbol) {
    run.preparedSymbolConsumed = true;
    run.bootstrapDeepDives = run.bootstrapDeepDives || new Set();
    run.bootstrapDeepDives.add(String(run.opts.preparedSymbol).toUpperCase());
  }
  if (machine?.clearCatalogNeed) run.catalogNeedConsumed = true;
  if (
    machine?.symbol &&
    machine.tool &&
    run.failedThisPass?.has(failureKey(machine.tool, machine.input || {}))
  ) {
    machine = { ...machine, step: "close", tool: null, input: null };
  }
  if (machine && !machine.step && !machine.tool && run.bootstrapScreenInjected) {
    machine.nextSymbol = await nextFreshTarget(run);
    if (
      run.researchStore &&
      !machine.nextSymbol &&
      !run.pass?.readinessSymbol &&
      !run.gateRedirect
    ) {
      if (hasNextBootstrapView(run)) {
        clearScreenDeliveries(run);
      } else {
        machine.queueExhausted = true;
      }
    }
  }
  return machine;
}

/**
 * One step of the agent loop: settle the market clock and open-market orders, ask the model,
 * apply the trader machine, check quotas, then run the tools.
 *
 * @returns {Promise<"continue"|"break"|null>} loop control (`null` = go on to the next step)
 */
export async function runIteration(run) {
  const { opts } = run;
  await syncLiveExchangeClock(run);
  await settleOpenMarketBuys(run);
  if (run.untilStop && run.iterations >= run.quotas.maxIterations) {
    await rollWindow(run, "step_window");
  }
  run.iterations += 1;
  const closeGuard = closeGuardWhenNoMarketCanProceed(new Date(), opts.closeGuardMinutes);
  if (closeGuard) {
    opts.onLlm?.({ phase: "skip", iteration: run.iterations, closeGuard });
    await waitMs(CLOSE_GUARD_WAIT_MS);
    return TURN.NEXT;
  }
  const replyBudget = planReplyBudget(run);
  const machine = await resolveMachine(run);
  // Every view is walked and nothing is left: a model call could only end the run.
  if (machine?.queueExhausted) {
    run.finalText = "All current candidates across bootstrap views are in cooldown.";
    run.stopReason = "end_turn";
    run.queueExhausted = true;
    return TURN.STOP;
  }
  const autoStep = planAutoStep(run, machine);
  if (autoStep) return runAutoStep(run, autoStep);
  const llmStarted = Date.now();
  opts.onLlm?.({ phase: "start", iteration: run.iterations });
  const call = prepareModelCall(run, machine, replyBudget);
  const reply = await requestModelReply(run, call, llmStarted);
  if (reply.control) return reply.control;
  const { response } = reply;
  acceptModelReply(run, response, reply.usedCap, llmStarted);
  run.autoPaused = false;

  let decision = null;
  let injection = null;
  if (machine) {
    const turn = applyTraderTurn(run, machine, response);
    decision = turn.decision;
    if (turn.retry) return TURN.NEXT;
    injection = turn.injection;
  }
  fillInjectedInput(machine, injection, response);
  syncAssistantToolBlocks(run, response);
  if (!Array.isArray(response.toolUseBlocks)) response.toolUseBlocks = [];
  if (!response.toolUseBlocks.length) {
    return handleNoToolReply(run, response, decision, machine);
  }
  return (
    (await checkQuotas(run, response.toolUseBlocks.length)) ??
    runReplyTools(run, response, decision)
  );
}
