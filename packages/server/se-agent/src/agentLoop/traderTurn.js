import { researchStep } from "../research/researchStep.js";
import { fingerprint } from "../research/researchCase.js";
import { parseTraderDecision, resolveTraderCloseTurn } from "../research/traderDecision.js";
import { buyCaseGate } from "../decisions/buyCaseGate.js";
import { deriveReadinessBrokerTool } from "../decisions/readinessCallTool.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { claimNextBootstrapScreenInput, screenedSymbols } from "./bootstrapScreen.js";

const CLOSE_RETRY_TEXT = {
  callTool:
    "CALL_TOOL is not valid on a close step. Reply with one JSON object whose action is CLOSE_QUALIFIED, CLOSE_REJECTED, or CLOSE_DEFERRED.",
  invalid:
    "The last reply was not a valid close decision. Reply with catalystAndFilingCheck (max 160), cashAndBalanceSheetCheck (max 160), duelAndJournalCheck (max 140), and decision.",
};

/**
 * The step code owns: the open case's next research step, a prepared first deep dive,
 * or an empty step.
 */
export async function traderStep(researchStore, opts) {
  const openCase = researchStore?.getOpenCase
    ? await researchStore.getOpenCase().catch(() => null)
    : null;
  if (openCase?.symbol && (!openCase.status || openCase.status === "OPEN")) {
    const step = researchStep(openCase, new Date(), {
      pendingCatalogNeed: opts.pendingCatalogNeed,
      problemsDir: opts.problemsDir,
      acceptedTopics: opts.acceptedTopics,
      ledgerPath: opts.ledgerPath,
    });
    const session = symbolExchangeSession(openCase.symbol, new Date());
    return {
      ...step,
      symbol: openCase.symbol,
      findings: openCase.findings || {},
      completedOperations: openCase.completedOperations || [],
      marketClosed: session?.known === true && session.isOpen === false,
    };
  }
  if (opts.preparedSymbol) {
    return {
      step: "deep_dive",
      tool: "get_company_deep_dive",
      input: { symbols: [opts.preparedSymbol] },
      text: "",
      completedOperations: [],
      marketClosed: false,
      prepared: true,
    };
  }
  return {
    step: "",
    tool: null,
    input: null,
    completedOperations: [],
    marketClosed: false,
  };
}

function toolUseBlock(id, name, input) {
  return { type: "tool_use", id, name, input: { ...(input || {}) } };
}

function closeBlock(run, machine, outcome, reason, need) {
  return {
    type: "tool_use",
    id: `decision_${run.iterations}`,
    name: "close_research_case",
    input: {
      outcome,
      reason,
      symbol: machine.symbol || null,
      ...(need ? { need } : {}),
    },
  };
}

/** The refusal text for a CLOSE_QUALIFIED the buy-case gate refused. */
function buyBarRefusalText(gate) {
  if (gate.newsShock) {
    return "CLOSE_QUALIFIED refused. Call get_company_disclosures with publishedAfter set to metrics.asOf. Do not close.";
  }
  if (gate.withheld) {
    return "CLOSE_QUALIFIED refused. The price-linked reading is older than 72h. Call get_company_deep_dive. Do not close.";
  }
  return "CLOSE_QUALIFIED refused. The buy bar does not clear. The case stays open.";
}

/** An accepted close becomes one close_research_case call, unless the buy bar refuses it. */
function acceptClose(run, machine, decision, response) {
  run.decisionRetries = 0;
  if (decision.action === "CLOSE_QUALIFIED") {
    const gate = buyCaseGate(machine.symbol, machine.findings);
    if (gate.refuse) {
      if (gate.row) run.barRefusals.push(gate.row);
      run.messages.push({ role: "user", content: buyBarRefusalText(gate) });
      return { retry: true };
    }
  }
  response.toolUseBlocks = [
    closeBlock(run, machine, decision.outcome, decision.reason, decision.need),
  ];
  return { retry: false };
}

/**
 * No open case and nothing prepared. The JSON reply format keeps a local model from emitting
 * a native tool call, so a bare CALL_TOOL here used to stall every pass (call_tool_mask_stall,
 * 322 of 324 cycles on 2026-12-06..09). Run the policy screen first (and step through built-in
 * whole-market views as batches finish), then deep-dive the next ranked name not opened.
 * The screen walks the universe in serialized, capped pages (see fetchHeatmapPool).
 */
function bootstrapInjection(run, machine) {
  if (!run.bootstrapScreenInjected) {
    const input = claimNextBootstrapScreenInput(run);
    run.bootstrapScreenInjected = true;
    if (input) return { tool: "screen_stocks_heatmap", input };
  }
  run.bootstrapDeepDives = run.bootstrapDeepDives || new Set();
  const fresh = (sym) => sym && !run.bootstrapDeepDives.has(String(sym).toUpperCase());
  // A partial screen leads nowhere, so after a case closes the research store's next fresh
  // name (closed and seated names skipped) keeps the pass going instead of a CALL_TOOL stall.
  // When `run.researchStore` is present, `machine.nextSymbol` already filtered out closed,
  // seated, and already-delivered names across both the stored screen and `screenedSymbols`.
  const candidates = run.researchStore
    ? [run.gateRedirect, machine?.nextSymbol]
    : [run.gateRedirect, ...screenedSymbols(run), machine?.nextSymbol];
  const next = candidates.find(fresh);
  if (!next) return null;
  run.bootstrapDeepDives.add(String(next).toUpperCase());
  if (run.gateRedirect === String(next).toUpperCase()) run.gateRedirect = null;
  return { tool: "get_company_deep_dive", input: { symbols: [next] } };
}

/**
 * The tool code would run for a bare CALL_TOOL: the step's tool, the next readiness broker
 * tool, or (with no open step) the bootstrap screen or next fresh deep dive. Null when code
 * has no tool to run. Claims a bootstrap name or screen when it returns one.
 */
export function codeChosenTool(run, machine) {
  if (!machine) return null;
  // The buy check goes first: the gate refuses research until it is done, and the model used to
  // close the refused name for a day (200581.SHE, 600125.SHG and ITH.LSE on 2026-12-31).
  if (run.pass?.readinessSymbol) {
    const check = deriveReadinessBrokerTool(run.pass.readinessSymbol, run.researchSeen);
    if (check) return check;
    if (!machine.tool) return null;
  }
  if (machine.tool) return { tool: machine.tool, input: { ...(machine.input || {}) } };
  if (!machine.step) return bootstrapInjection(run, machine);
  return null;
}

/** A CALL_TOOL reply with no tool call runs the step's tool, or the next readiness broker tool. */
function injectCalledTool(run, machine, response) {
  const injection = codeChosenTool(run, machine);
  if (injection) {
    response.toolUseBlocks = [
      toolUseBlock(`call_${run.iterations}`, injection.tool, injection.input),
    ];
  }
  return injection;
}

/**
 * With no open case there is nothing to close: a close decision there is read as CALL_TOOL, so
 * the step's tool (or the next fresh name) is injected and a repeat counts toward the stall
 * limit. It used to be refused by the buy bar and retried every turn (2026-12-10 02:29-02:36Z,
 * 11 identical CLOSE_QUALIFIED replies, no tool run).
 */
function noCaseDecision(machine, decision) {
  if (machine?.step || machine?.symbol || !decision?.ok || !decision.outcome) return decision;
  return { ok: true, action: "CALL_TOOL", ignoredClose: decision.action };
}

/**
 * With no open step, a deep dive the model asks for on another name after the gate said
 * "Research X first" goes to X. The model used to ask for the next refused name until the
 * stall limit (2026-12-10 02:52-02:59Z: ORA.AU, WPR.AU, WBC.AU, PRN.AU, SCG.AU, all refused).
 */
/** Screens forced in a row without one running: a screen the gate keeps refusing is not forced again. */
const MAX_GATE_SCREENS = 2;

/**
 * The gate asked for a fresh screen first ("No fresh screen has run yet on this pass"): the
 * model's next research call (or a bare CALL_TOOL) runs the screen instead. The model used
 * to ask for another deep dive each turn until the stall limit (2026-12-10 07:58-08:12Z,
 * 7 refusals, the live cycle ended call_tool_mask_stall).
 */
/** Whether the gate's requested tool should be forced on this step. */
export function gateToolDue(run, machine) {
  if (!run.gateTool || machine?.step || machine?.tool) return false;
  return (run.gateScreens || 0) < MAX_GATE_SCREENS;
}

/** Claim the gate's requested tool: its input, with the screen counter advanced. */
export function claimGateTool(run) {
  const tool = run.gateTool;
  const defaultScreenFp = fingerprint("screen_stocks_heatmap", {});
  const input =
    tool === "screen_stocks_heatmap" && run.pass?.delivered?.has(defaultScreenFp)
      ? claimNextBootstrapScreenInput(run) || {}
      : {};
  run.gateScreens = (run.gateScreens || 0) + 1;
  run.gateTool = null;
  return { tool, input };
}

function followGateTool(run, machine, response) {
  if (!gateToolDue(run, machine)) return false;
  const blocks = Array.isArray(response.toolUseBlocks) ? response.toolUseBlocks : [];
  if (blocks.some((block) => block?.name === run.gateTool)) return false;
  const research = blocks.find((block) => block?.name !== "close_research_case");
  const id = research?.id || `call_${run.iterations}`;
  const { tool, input } = claimGateTool(run);
  response.toolUseBlocks = [toolUseBlock(id, tool, input)];
  return true;
}

function followGateRedirect(run, machine, response) {
  if (followGateTool(run, machine, response)) return;
  const target = run.gateRedirect;
  if (!target || machine?.step || machine?.tool || !Array.isArray(response.toolUseBlocks)) return;
  // One redirect per name: a name the controller already sent is not forced again.
  if (run.bootstrapDeepDives?.has(target)) return;
  let redirected = false;
  response.toolUseBlocks = response.toolUseBlocks.map((block) => {
    if (block?.name !== "get_company_deep_dive") return block;
    const asked = (block.input?.symbols || []).map((sym) => String(sym).toUpperCase());
    if (asked.length === 1 && asked[0] === target) return block;
    redirected = true;
    return toolUseBlock(block.id, "get_company_deep_dive", { symbols: [target] });
  });
  if (redirected) {
    run.bootstrapDeepDives = run.bootstrapDeepDives || new Set();
    run.bootstrapDeepDives.add(target);
    run.gateRedirect = null;
  }
}

/**
 * Apply the trader state machine to one model reply: keep only the step's tool, turn a close
 * decision into a close call (or a retry), and inject the step's tool for a bare CALL_TOOL.
 *
 * @returns {{ retry: boolean, decision: object, injection: object|null }}
 */
export function applyTraderTurn(run, machine, response) {
  const decision = noCaseDecision(machine, parseTraderDecision(response.text));
  followGateRedirect(run, machine, response);
  if (machine.tool && Array.isArray(response.toolUseBlocks)) {
    response.toolUseBlocks = response.toolUseBlocks.filter(
      (block) => block.name === machine.tool || block.name === "close_research_case"
    );
  }
  const turn = resolveTraderCloseTurn({
    step: machine.step,
    mandatory: machine.mandatory || null,
    decision,
    retries: run.decisionRetries,
  });
  const result = { retry: false, decision, injection: null };
  if (turn.action === "retry") {
    run.decisionRetries += 1;
    run.messages.push({
      role: "user",
      content:
        decision.action === "CALL_TOOL" ? CLOSE_RETRY_TEXT.callTool : CLOSE_RETRY_TEXT.invalid,
    });
    return { ...result, retry: true };
  }
  if (turn.action === "defer") {
    run.decisionRetries = 0;
    response.toolUseBlocks = [closeBlock(run, machine, turn.outcome, turn.reason)];
  } else if (turn.action === "ignore_qualified") {
    response.toolUseBlocks = (response.toolUseBlocks || []).filter(
      (block) => block.name === machine.tool
    );
    if (!response.toolUseBlocks.length && machine.tool) {
      response.toolUseBlocks = [
        toolUseBlock(`call_${run.iterations}`, machine.tool, machine.input),
      ];
    }
  } else if (turn.action === "accept") {
    return {
      ...result,
      retry: acceptClose(run, machine, decision, response).retry,
    };
  } else if (
    (!response.toolUseBlocks || response.toolUseBlocks.length === 0) &&
    decision.ok &&
    decision.action === "CALL_TOOL"
  ) {
    result.injection = injectCalledTool(run, machine, response);
  }
  return result;
}

/**
 * Fill arguments the step already knows into the injected tool's blocks when the model left
 * them empty. The model's own non-empty arguments win.
 */
export function fillInjectedInput(machine, injection, response) {
  const injectInput =
    machine?.input && injection?.tool === machine.tool ? machine.input : injection?.input || null;
  if (!injection?.tool || !injectInput || !Array.isArray(response.toolUseBlocks)) return;
  for (const block of response.toolUseBlocks) {
    if (block.name !== injection.tool) continue;
    const input = block.input && typeof block.input === "object" ? { ...block.input } : {};
    for (const [key, value] of Object.entries(injectInput)) {
      const missing =
        input[key] == null ||
        input[key] === "" ||
        (Array.isArray(input[key]) && input[key].length === 0);
      if (missing) input[key] = value;
    }
    block.input = input;
  }
}
