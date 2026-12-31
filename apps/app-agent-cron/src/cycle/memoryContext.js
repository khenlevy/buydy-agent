import logger from "@buydy/se-logger";
import {
  buildTraderCyclePolicy,
  computePortfolioBudget,
  formatPortfolioBudgetForPrompt,
  formatPreopenPriorityForPrompt,
  formatTraderCyclePolicyBlock,
  getTraderMemory,
  confirmedSeatSymbols,
  keepBestOpportunities,
  LOCAL_OWNER_USER_ID,
  memoryForCycle,
  resolvePositionSymbol,
  resolveRiskLimitsFromEnv,
} from "@buydy/se-agent";
import { readAcceptedCatalogTopics } from "../catalogNeedLedger.js";
import { promptBook, openPreparedEntries } from "../cycleContext.js";
import { readBook } from "../picksFile.js";
import { preparedMarkets } from "../prepareUpcomingMarkets.js";
import { recordSlate } from "../researchSlate.js";
import { slateSeats } from "./cycleState.js";
import { mapBrokerBook } from "../traderBook.js";
import { prepEvent } from "../traderStateMachine.js";

/** Without a live book: memory positions for the same broker, else book.json. */
function fallBackToStoredBook(state, memory, sameBrokerAsMemory) {
  const savedBook = readBook();
  if (
    sameBrokerAsMemory &&
    Array.isArray(memory?.openPositions) &&
    memory.openPositions.length > 0
  ) {
    state.initialHeldPositions = memory.openPositions;
  } else if (savedBook.positions.length > 0) {
    state.initialHeldPositions = savedBook.positions;
  }
  if (state.workingSymbolList.length === 0) {
    state.workingSymbolList = mapBrokerBook([], savedBook.orders).workingSymbols;
  }
}

/** Drop occupied names from the saved board; rewrite picks.json only when one was dropped. */
function cleanSavedPicks(state, occupiedSet) {
  if (!state.savedPicks.opportunities?.length) return;
  const cleanedPicks = keepBestOpportunities(
    state.savedPicks.opportunities,
    [],
    new Date().toISOString(),
    { heldSymbols: occupiedSet, seats: slateSeats(state) }
  );
  if (cleanedPicks.opportunities.length !== state.savedPicks.opportunities.length) {
    state.savedPicks = recordSlate({
      slate: cleanedPicks,
      occupied: [...occupiedSet],
      allowEmpty: true,
    }).picks;
  }
}

/** Confirmed, unoccupied seats: the names research skips. Provisional seats stay researchable. */
function unoccupiedBoardSymbols(savedPicks, occupiedSet) {
  return [
    ...new Set(
      confirmedSeatSymbols(savedPicks.opportunities || []).filter(
        (sym) => sym && !occupiedSet.has(sym)
      )
    ),
  ];
}

function applyMemoryView(state, view) {
  state.readinessSymbol = view.readinessSymbol;
  state.memoryHaltActive = view.haltActive;
  state.memoryHaltReason = view.haltReason;
  state.memoryForPrompt = view.memory;
  state.traderPolicy = buildTraderCyclePolicy(view.memory, { pinHeatmapView: false });
  state.policyBlock = formatTraderCyclePolicyBlock(state.traderPolicy);
}

function promptBudgetFor(state, { book, env, canTrade, sameBrokerAsMemory }) {
  const memoryIbkr = state.memoryForPrompt?.ibkr;
  return computePortfolioBudget({
    account: state.liveAccountSummary || {
      netLiquidationUsd: sameBrokerAsMemory ? memoryIbkr?.equity : null,
      cash: sameBrokerAsMemory ? memoryIbkr?.cash : null,
    },
    positions: book.positions,
    openOrders: state.livePositionsLoaded ? state.initialOpenOrders : book.openOrders,
    riskLimits: {
      ...resolveRiskLimitsFromEnv(env),
      haltActive:
        !canTrade || (state.memoryHaltActive && state.memoryHaltReason !== "ibkr_expired"),
    },
    fallbackEquityUsd: null,
  });
}

async function prepareMarkets(state, { dataProvider, traderTrace }) {
  state.prep.entries = await preparedMarkets({
    provider: dataProvider,
    now: new Date(),
    entries: [],
    avoidSymbols: state.traderPolicy?.avoidSymbols,
    log: logger,
  }).catch(() => []);
  state.preparedEntries = openPreparedEntries(state.prep.entries, [
    ...state.heldSymbolList,
    ...state.workingSymbolList,
    ...state.boardSymbols,
  ]);
  traderTrace.apply(prepEvent(state.prep.entries));
}

async function loadMemoryInto(state, { broker, env, canTrade, dataProvider, traderTrace }) {
  const memory = await getTraderMemory({ userId: LOCAL_OWNER_USER_ID });
  const sameBrokerAsMemory = !memory?.brokerKind || memory.brokerKind === broker.kind;
  if (!state.livePositionsLoaded) fallBackToStoredBook(state, memory, sameBrokerAsMemory);
  state.heldSymbolList = [
    ...new Set(state.initialHeldPositions.map(resolvePositionSymbol).filter(Boolean)),
  ];
  const occupiedSet = new Set([...state.heldSymbolList, ...state.workingSymbolList]);
  // Read before the first slate write, so the bank keeps its configured size.
  state.strategySettings = resolveRiskLimitsFromEnv(env).strategy;
  cleanSavedPicks(state, occupiedSet);
  state.boardSymbols = unoccupiedBoardSymbols(state.savedPicks, occupiedSet);
  const liveSlotRoom =
    state.initialHeldPositions.length + state.initialOpenOrders.length <
    resolveRiskLimitsFromEnv(env).maxOpenPositions;
  const book = promptBook({
    liveLoaded: state.livePositionsLoaded,
    held: state.initialHeldPositions,
    orders: state.initialOpenOrders,
    memoryOrders: memory?.openOrders,
  });
  const view = memoryForCycle(memory, book, occupiedSet, {
    liveSlotRoom,
    acceptedTopics: readAcceptedCatalogTopics(),
  });
  applyMemoryView(state, view);
  state.promptBudget = promptBudgetFor(state, { book, env, canTrade, sameBrokerAsMemory });
  await prepareMarkets(state, { dataProvider, traderTrace });
  state.preopenBlock = formatPreopenPriorityForPrompt(state.prep.entries);
  state.budgetBlock = formatPortfolioBudgetForPrompt(state.promptBudget, book.positions);
}

/**
 * Working memory, the seated board, the prompt budget, and the prepared market batch.
 * A failure is logged and leaves the rest of `state` at its defaults.
 *
 * @param {object} state cycle state (mutated)
 * @param {{ broker: object, env: object, canTrade: boolean, dataProvider: object, traderTrace: object }} input
 */
export async function loadMemoryContext(state, input) {
  try {
    await loadMemoryInto(state, input);
  } catch (err) {
    logger.business("[app-agent-cron] memory-load-warn", {
      error: err?.message || String(err),
    });
  }
}
