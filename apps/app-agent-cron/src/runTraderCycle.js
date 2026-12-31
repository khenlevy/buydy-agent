import path from "node:path";
import logger from "@buydy/se-logger";
import {
  bindMarketReader,
  buildTraderCyclePolicy,
  classifyCycleFailure,
  createAgentTools,
  createMongoResearchStore,
  hasOpenStockExchange,
  LOCAL_OWNER_USER_ID,
  symbolExchangeSession,
  TRADER_GATE_PROMPT,
  agentTraderLogDir,
  inspectLocalSafetyState,
  runningUnderTest,
} from "@buydy/se-agent";
import { openBrokerSession } from "./brokerSession.js";
import { verifyZeroInboundPosture } from "./security/verifyZeroInboundPosture.js";
import { caseOutcome, createCycleAudit } from "./audit/auditEvent.js";
import { resolvePlaybookPrompt } from "./playbooks/tradingPlaybooks.js";
import { persistTraderCycle } from "./persistTraderCycle.js";
import { runTraderPass } from "./runTraderPass.js";
import { firstPreparedSymbol } from "./cycleContext.js";
import { nextCycleDelayMs } from "./cyclePace.js";
import { createResolveLiveCanTrade } from "./resolveLiveCanTrade.js";
import { bindTraderTrace, createTraderTrace } from "./traderStateMachine.js";
import {
  applySessionTrace,
  createCycleBroker,
  createCycleDataProvider,
  ensureCycleTransport,
  ensureLocalModel,
  reportedIbkrReady,
} from "./cycle/cycleBroker.js";
import {
  cycleDoneRow,
  cycleStartRow,
  indexLoadRow,
  liveShockRow,
  policyRow,
} from "./cycle/cycleAuditRows.js";
import { restoreDataPath } from "./cycle/dataPathCheck.js";
import { bookSource } from "./accountSource.js";
import { refreshPortfolio } from "./portfolioFile.js";
import { buildTraderUserMessage } from "./cycle/cyclePrompt.js";
import { createCycleState, memoryBlocksBuys } from "./cycle/cycleState.js";
import { loadLiveBook } from "./cycle/liveBook.js";
import { createBenchSprint, createPreopenFocus } from "./cycle/benchSprint.js";
import { createHoldingShadow } from "./holdingShadow/holdingShadow.js";
import { loadMemoryContext } from "./cycle/memoryContext.js";
import {
  beginCyclePass,
  createApplySeat,
  loadIndex,
  pollLiveShock,
  loadHeldSectors,
  stampBoardLiquidity,
} from "./cycle/researchContext.js";

const TRACE_CAPACITY = 20;

function errorText(err) {
  return err?.message || String(err);
}

/** Case hooks the agent loop calls when it observes or closes a case. */
function caseHooks(applySeat) {
  return {
    onCaseObserved(openCase) {
      try {
        const seated = applySeat(openCase, "open");
        return seated.changed ? seated.opportunities : null;
      } catch {
        return null;
      }
    },
    onCaseClosed(closed) {
      try {
        return applySeat(closed, "close").opportunities;
      } catch (err) {
        logger.business("[app-agent-cron] picks-write-warn", {
          error: errorText(err),
        });
        return null;
      }
    },
  };
}

/** Live book accessors the agent loop reads and replaces after a broker sync. */
function bookHooks(state) {
  return {
    bookPositions: () => state.initialHeldPositions,
    openOrders: () => state.initialOpenOrders,
    assignBook: (synced) => {
      state.heldSymbolList = synced.heldSymbols;
      state.workingSymbolList = synced.workingSymbols;
      state.initialHeldPositions = synced.bookPositions;
      state.initialOpenOrders = synced.openOrders;
      if (synced.picks) state.savedPicks = synced.picks;
    },
  };
}

/** Persist is best-effort for the pass: a failure is logged and audited, never thrown. */
async function persistPass(input, audit) {
  try {
    return await persistTraderCycle(input);
  } catch (err) {
    const error = errorText(err);
    logger.business("[app-agent-cron] persist-warn", { error });
    audit({ kind: "persist", error });
    return null;
  }
}

/** The page's own figures, read after the pass so they never delay an order. */
async function refreshPortfolioPage({ broker, dataProvider }) {
  try {
    await refreshPortfolio({ broker, dataProvider });
  } catch (err) {
    logger.warn("portfolio page file not written", {
      action: "portfolioWriteFailed",
      reason: "local_write_failed",
      error: errorText(err),
    });
  }
}

function auditPolicy(audit, { persist, traderPolicy, durationMs, outcome }) {
  const learnedPolicy = persist?.memory
    ? buildTraderCyclePolicy(persist.memory, { pinHeatmapView: false })
    : traderPolicy;
  try {
    audit(policyRow({ learnedPolicy, durationMs, persist, outcome }));
  } catch {
    /* audit file is best-effort */
  }
}

/** Wait before the next pass: shorter while a case is open or a market is open. */
function delayAfterPass(result, state) {
  const openCase = result?.openCase;
  return nextCycleDelayMs({
    queueExhausted: result?.queueExhausted === true,
    marketOpen: hasOpenStockExchange(new Date()),
    caseOpen: Boolean(openCase?.symbol && (!openCase.status || openCase.status === "OPEN")),
    caseExchange: openCase?.symbol ? symbolExchangeSession(openCase.symbol).exchange : null,
    filledExchanges: state.filledExchanges,
    buysToday: state.buyDay.buys?.length || 0,
    deployedPct: state.promptBudget?.deployedPct ?? null,
    maxDeployedPct: state.promptBudget?.maxDeployedPct ?? null,
  });
}

/**
 * Transport, model, data provider, broker, broker session, trace, and tools.
 * Order matters: the loopback check runs before any model or broker call.
 */
async function setupCycle(options, env) {
  const securityPosture = verifyZeroInboundPosture(env);
  const sshTunnel = ensureCycleTransport(options, env);
  if (sshTunnel?.enabled) await restoreDataPath(env);
  await ensureLocalModel(options, env, securityPosture);
  const dataProvider = createCycleDataProvider(options, env, sshTunnel);
  // Shadow writers inside the research store read the market through this provider too.
  bindMarketReader(dataProvider);
  const { broker, brokerKind, brokerIsIbkr } = createCycleBroker(options, env, dataProvider);
  const session = await openBrokerSession({
    broker,
    brokerKind,
    env,
    logger,
    onAuthenticated: () => options.onIbkrAuthenticated?.(),
    requestRecover: () => options.ibkrKeepalive?.requestRecover?.(),
  });
  const traderTrace = createTraderTrace(TRACE_CAPACITY);
  bindTraderTrace(traderTrace);
  applySessionTrace(traderTrace, session);
  const localState = runningUnderTest()
    ? { ok: true, reasons: [] }
    : inspectLocalSafetyState(agentTraderLogDir());
  const allowOrderPlacement = securityPosture.allowOrderPlacement && localState.ok;
  const resolveLiveCanTrade = createResolveLiveCanTrade({
    env,
    broker,
    brokerIsIbkr,
    allowOrderPlacement,
    session,
    onAuthenticated: () => options.onIbkrAuthenticated?.(),
  });
  const tools = createAgentTools(dataProvider, {
    broker,
    allowOrderPlacement: allowOrderPlacement && session.ready,
  });
  return {
    env,
    securityPosture,
    sshTunnel,
    dataProvider,
    broker,
    brokerKind,
    session,
    traderTrace,
    allowOrderPlacement,
    resolveLiveCanTrade,
    canTrade: session.ready,
    tools,
  };
}

/** Live book, memory, index, live shock, and the research case for the prompt. */
async function prepareCycle(setup) {
  const { broker, env, canTrade, dataProvider, traderTrace, session } = setup;
  const state = createCycleState();
  state.market = dataProvider;
  await loadLiveBook(state, { broker, canTrade });
  await loadMemoryContext(state, {
    broker,
    env,
    canTrade,
    dataProvider,
    traderTrace,
  });
  const researchStore = createMongoResearchStore({
    userId: LOCAL_OWNER_USER_ID,
  });
  await loadIndex(state);
  await loadHeldSectors(state);
  await stampBoardLiquidity(state);
  await pollLiveShock(state, { canTrade, session, broker });
  const applySeat = createApplySeat(state);
  await beginCyclePass(state, { researchStore, canTrade, applySeat });
  return { state, researchStore, applySeat };
}

function auditCycleStart(audit, setup, state, flags) {
  audit(indexLoadRow(state.indexLoad));
  if (state.liveShock) audit(liveShockRow(state.liveShock));
  audit(
    cycleStartRow({
      broker: setup.broker,
      dataProvider: setup.dataProvider,
      allowOrderPlacement: setup.allowOrderPlacement,
      traderPolicy: state.traderPolicy,
      ibkrReady: flags.ibkrReady,
      haltActive: flags.haltActive,
      liveGate: setup.securityPosture.liveGate || null,
      accountId: bookSource(setup.env).accountId,
    })
  );
}

/** Everything the agent loop needs for one pass. Book and seat hooks write back into `state`. */
function traderPassInput(setup, prepared, run) {
  const { state, researchStore, applySeat } = prepared;
  return {
    env: setup.env,
    signal: run.options.signal,
    completeMessages: run.options.completeMessages,
    llmProvider: setup.securityPosture.llmProvider,
    userMessage: run.userMessage,
    systemPrompt: TRADER_GATE_PROMPT,
    traderMachine: true,
    pendingCatalogNeed: state.memoryForPrompt?.pendingCatalogNeed || null,
    problemsDir: agentTraderLogDir(),
    ledgerPath: path.resolve(process.cwd(), "logs/auto-heal/ledger.json"),
    ibkrReady: run.ibkrReady,
    preparedSymbol: state.caseOpen ? null : firstPreparedSymbol(state.preparedEntries),
    tools: setup.tools,
    allowOrderPlacement: setup.allowOrderPlacement,
    haltActive: run.haltActive,
    memoryBlocksBuys: run.buysBlocked,
    traderPolicy: state.traderPolicy,
    researchStore,
    tablePeers: state.savedPicks.opportunities || [],
    marketOpen: setup.canTrade,
    alwaysOpenBroker: setup.brokerKind.startsWith("bybit-"),
    resumeFingerprints: state.resumeFingerprints,
    boardSymbols: state.boardSymbols,
    heldSymbols: state.heldSymbolList,
    sectorHoldings: state.sectorHoldings,
    equityUsd: state.liveAccountSummary?.netLiquidationUsd ?? null,
    workingSymbols: state.workingSymbolList,
    readinessSymbol: state.readinessSymbol,
    dataProvider: setup.dataProvider,
    broker: setup.broker,
    log: logger,
    audit: run.audit,
    orderAttempts: run.orderAttempts,
    prep: state.prep,
    buyZone: state.strategySettings?.buyZone,
    exchangeBuyLimits: {
      maxBuysPerExchange: state.strategySettings?.maxBuysPerExchange,
      repeatBuyRank: state.strategySettings?.repeatBuyRank,
    },
    holdingShadow: run.holdingShadow,
    onMarketsPrepared: createBenchSprint(state),
    focusPreopenEntries: createPreopenFocus(state, { researchStore }),
    resolveLiveCanTrade: setup.resolveLiveCanTrade,
    ...bookHooks(state),
    ...caseHooks(applySeat),
  };
}

/** Run the agent loop; a failure is audited as `cycle_failed` and rethrown. */
async function runPassOrAudit(input, { audit, startedAt, broker }) {
  try {
    return await runTraderPass(input);
  } catch (err) {
    const error = errorText(err);
    audit({
      kind: "cycle_failed",
      durationMs: Date.now() - startedAt,
      error,
      failure: classifyCycleFailure(error),
      brokerKind: broker.kind,
    });
    throw err;
  }
}

/** Audit the finished pass, persist it, and audit the learned policy. */
async function finishCycle(setup, prepared, run, result) {
  const { broker, allowOrderPlacement, env, canTrade } = setup;
  const { state } = prepared;
  const durationMs = Date.now() - run.startedAt;
  const outcome = caseOutcome(result);
  const auditFile = run.audit(
    cycleDoneRow({ result, durationMs, broker, allowOrderPlacement, outcome })
  );
  const persist = await persistPass(
    {
      userId: LOCAL_OWNER_USER_ID,
      playbookId: run.playbookId,
      durationMs,
      result,
      broker,
      env,
      ibkrReady: canTrade,
      allowOrderPlacement,
      savedPicks: state.savedPicks.opportunities,
      screenLeader: outcome.nextSymbol || "",
      orderAttempts: run.orderAttempts,
      preparedEntries: state.preparedEntries,
      dataProvider: setup.dataProvider,
    },
    run.audit
  );
  // Shadow only: scores past rotation / trailing-exit calls and real sales; never trades.
  await run.holdingShadow?.settle();
  if (canTrade) await refreshPortfolioPage(setup);
  auditPolicy(run.audit, {
    persist,
    traderPolicy: state.traderPolicy,
    durationMs,
    outcome,
  });
  if (persist?.bookIntegrity || persist?.settledTheses?.length) {
    try {
      run.audit({
        kind: "book_integrity",
        ...(persist.bookIntegrity || {}),
        settled: persist.settledTheses || [],
      });
    } catch {
      /* audit file is best-effort */
    }
  }
  return { auditFile, durationMs, persist };
}

/**
 * Executes a single zero-inbound agent trading/research pass.
 *
 * @param {Object} [options]
 * @param {string} [options.playbookId]
 * @param {string} [options.prompt]
 * @param {Object} [options.dataProvider]
 * @param {Object} [options.broker]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {Function} [options.completeMessages]
 * @param {() => void} [options.onIbkrAuthenticated]
 * @param {{ requestRecover?: () => Promise<void> }} [options.ibkrKeepalive]
 */
export async function runTraderCycle(options = {}) {
  const env = options.env || process.env;
  const setup = await setupCycle(options, env);
  const prepared = await prepareCycle(setup);
  const { state } = prepared;
  const { playbookId } = resolvePlaybookPrompt(
    options.playbookId || env.AGENT_PLAYBOOK_ID,
    options.prompt || env.AGENT_PROMPT,
    { viewId: state.traderPolicy.nextViewId }
  );
  const buysBlocked = memoryBlocksBuys(state);
  const userMessage = buildTraderUserMessage(state, setup.session);
  const ibkrReady = reportedIbkrReady(setup.session);
  const haltActive = !setup.canTrade || buysBlocked;
  const startedAt = Date.now();
  const audit = createCycleAudit({ cycleId: `cycle_${startedAt}`, playbookId });
  auditCycleStart(audit, setup, state, { ibkrReady, haltActive });

  const run = {
    options,
    userMessage,
    ibkrReady,
    haltActive,
    buysBlocked,
    audit,
    startedAt,
    playbookId,
    orderAttempts: [],
    holdingShadow: createHoldingShadow({
      settings: state.strategySettings,
      dataProvider: setup.dataProvider,
      audit,
    }),
  };
  const result = await runPassOrAudit(traderPassInput(setup, prepared, run), {
    audit,
    startedAt,
    broker: setup.broker,
  });
  const { auditFile, durationMs, persist } = await finishCycle(setup, prepared, run, result);

  return {
    ...result,
    playbookId,
    brokerKind: setup.broker.kind,
    securityPosture: setup.securityPosture,
    sshTunnel: setup.sshTunnel,
    auditFile,
    durationMs,
    persist,
    ibkrReady,
    nextCycleDelayMs: delayAfterPass(result, state),
  };
}
