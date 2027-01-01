import { BUYDY_AGENT_SYSTEM_PROMPT } from "../systemPrompt.js";
import { toAnthropicToolDefinitions } from "../tools/index.js";
import { createAgentExecutionContext } from "../context/agentExecutionContext.js";
import { isAgentLlmConfigured, resolveAgentLlmClient } from "../llm/resolveAgentLlmClient.js";
import { normalizeOpenMarketBuyDayState } from "../decisions/screenOpenMarketBuys.js";
import { snapshotExchangeSessions } from "../sessions/exchangeSessions.js";
import { DEFAULT_MAX_ITERATIONS } from "./loopConstants.js";
import { provisionalSeatSymbols } from "../journal/opportunitySlate.js";
import { applyBoardToPass, normalizeSymbols } from "./loopHelpers.js";

/** Venues trading now (BYBIT never closes, so it never "opens"). */
export function openVenues(now) {
  return new Set(
    snapshotExchangeSessions(now)
      .filter((row) => row.isOpen && row.exchange !== "BYBIT")
      .map((row) => row.exchange)
  );
}

function resolveContext(opts, env) {
  const { maxIterations } = opts;
  return (
    opts.context ||
    createAgentExecutionContext({
      principal: opts.principal,
      maxIterations: maxIterations || DEFAULT_MAX_ITERATIONS,
      maxToolCallsPerRun: opts.maxToolCallsPerRun,
      maxTokensPerRun: opts.maxTokensPerRun,
      env,
      allowOrderPlacement: opts.allowOrderPlacement,
      userRiskLimits: opts.userRiskLimits,
      traderPolicy: opts.traderPolicy,
    })
  );
}

function assertLlmConfigured(opts, env, overrides) {
  if (opts.completeMessages || isAgentLlmConfigured(env, overrides)) return;
  const err = new Error(
    "Agent LLM is not configured. Set AGENT_LLM_PROVIDER=ollama (local) or ANTHROPIC_API_KEY."
  );
  err.statusCode = 503;
  throw err;
}

/** The pass the research gate sees: seated names, delivered fingerprints, readiness symbol. */
function createPass(opts, untilStop) {
  const initialHeld = normalizeSymbols(opts.heldSymbols);
  const initialWorking = normalizeSymbols(opts.workingSymbols);
  const rawReadiness = opts.readinessSymbol
    ? String(opts.readinessSymbol).trim().toUpperCase()
    : null;
  return {
    delivered: new Set(Array.isArray(opts.resumeFingerprints) ? opts.resumeFingerprints : []),
    boardSymbols: Array.isArray(opts.boardSymbols) ? [...opts.boardSymbols] : [],
    provisionalSymbols: provisionalSeatSymbols(opts.tablePeers),
    sectorHoldings: Array.isArray(opts.sectorHoldings) ? opts.sectorHoldings : [],
    equityUsd: opts.equityUsd ?? null,
    canTradeSymbol: opts.canTradeSymbol,
    heldSymbols: [...initialHeld],
    workingSymbols: [...initialWorking],
    readinessSymbol:
      rawReadiness && !initialHeld.includes(rawReadiness) && !initialWorking.includes(rawReadiness)
        ? rawReadiness
        : null,
    untilStop,
    onCaseClosed: null,
    onCaseObserved: null,
  };
}

/**
 * The context every tool receives. A board callback that returns peers re-seats the table.
 */
function createResearchSession({ opts, context, pass, researchStore, marketOpen }) {
  const researchSession = {
    ...context,
    researchStore,
    marketOpen,
    initialBoardSymbols: [...pass.boardSymbols],
    tablePeers: Array.isArray(opts.tablePeers) ? [...opts.tablePeers] : [],
    heldSymbols: pass.heldSymbols,
    workingSymbols: pass.workingSymbols,
    sectorHoldings: pass.sectorHoldings,
    equityUsd: pass.equityUsd,
    canTradeSymbol: pass.canTradeSymbol,
    lastResearchClose: null,
  };
  const reseatFrom = (callbackName) => async (caseDoc) => {
    if (!caseDoc?.symbol) return;
    if (typeof opts[callbackName] !== "function") return;
    const updatedPeers = await opts[callbackName](caseDoc);
    if (Array.isArray(updatedPeers)) {
      researchSession.tablePeers = updatedPeers;
      applyBoardToPass(pass, updatedPeers);
    }
  };
  researchSession.onCaseClosed = reseatFrom("onCaseClosed");
  researchSession.onCaseObserved = reseatFrom("onCaseObserved");
  pass.onCaseClosed = researchSession.onCaseClosed;
  pass.onCaseObserved = researchSession.onCaseObserved;
  return researchSession;
}

/** Open-market buy/sell bookkeeping that lives for the whole run. */
function createMarketState(opts) {
  return {
    boughtOpenMarkets: new Set(),
    checkedOpenHoldings: new Set(),
    reportedOpenMarketCheck: false,
    dayState: normalizeOpenMarketBuyDayState(
      typeof opts.readOpenMarketBuyDayState === "function"
        ? opts.readOpenMarketBuyDayState()
        : opts.openMarketBuyDayState,
      new Date()
    ),
    screenCache: { at: 0, rows: null },
    preopenEntries: [],
    activePreopen: [],
    preopenAnnounced: new Set(),
    brokerHaltedThisPass: false,
    brokerHaltUntil: 0,
    prevOpenVenues: null,
  };
}

/**
 * Validate the options and build the mutable state of one agent run.
 * Throws when `userMessage` is empty or no LLM is configured.
 */
export function createRunState(opts) {
  const {
    userMessage,
    conversationHistory = [],
    tools = [],
    systemPrompt = BUYDY_AGENT_SYSTEM_PROMPT,
    maxIterations,
    llmProvider,
    model: modelOverride,
    llmBaseUrl,
    env = process.env,
    researchStore = null,
    marketOpen = null,
  } = opts;
  if (!userMessage || !String(userMessage).trim()) {
    throw new Error("userMessage is required");
  }
  const context = resolveContext(opts, env);
  const quotas = {
    maxIterations: Math.min(
      maxIterations || context.quotas.maxIterations,
      context.quotas.maxIterations
    ),
    maxToolCallsPerRun: context.quotas.maxToolCallsPerRun,
    maxTokensPerRun: context.quotas.maxTokensPerRun,
  };
  const overrides = { llmProvider, model: modelOverride, baseUrl: llmBaseUrl };
  assertLlmConfigured(opts, env, overrides);

  const untilStop = opts.untilStop === true;
  const pass = createPass(opts, untilStop);
  const researchSession = createResearchSession({
    opts,
    context,
    pass,
    researchStore,
    marketOpen,
  });
  const resolvedClient = resolveAgentLlmClient(env, overrides);
  const run = {
    opts,
    env,
    tools,
    systemPrompt,
    userMessage,
    context,
    quotas,
    untilStop,
    researchStore,
    marketOpen,
    pass,
    researchSession,
    completeMessages: opts.completeMessages || resolvedClient.completeMessages,
    apiKey: resolvedClient.apiKey,
    model: resolvedClient.model,
    provider: resolvedClient.provider,
    messages: [
      ...(Array.isArray(conversationHistory) ? conversationHistory : []),
      { role: "user", content: String(userMessage).trim() },
    ],
    researchSeen: new Set(),
    failedThisPass: new Map(),
    stockScreens: [],
    repeatedEvidence: null,
    dataPathDown: false,
    badXml: 0,
    decisionRetries: 0,
    barRefusals: [],
    netRetries: 0,
    intentCount: 0,
    anthropicTools: toAnthropicToolDefinitions(tools),
    usage: { inputTokens: 0, outputTokens: 0 },
    toolCalls: [],
    iterations: 0,
    finalText: "",
    stopReason: null,
    callToolStall: { count: 0, fingerprint: "" },
    catalogNeedConsumed: false,
    market: createMarketState(opts),
    aborted: () => Boolean(opts.signal?.aborted),
  };
  // The first prompt (and any prior chat history): what a case transcript resets to.
  run.headLength = run.messages.length;
  run.market.prevOpenVenues = openVenues(new Date());
  return run;
}
