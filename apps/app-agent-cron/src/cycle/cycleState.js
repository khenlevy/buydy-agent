import { buildTraderCyclePolicy, resolveStrategySettingsFromEnv } from "@buydy/se-agent";
import { readPicks } from "../picksFile.js";

/**
 * Mutable state of one trader cycle. Each setup step fills part of it; a step that throws
 * leaves what it already filled, and later steps read the rest at its defaults.
 */
export function createCycleState() {
  return {
    comparison: "",
    caseOpen: false,
    preparedEntries: [],
    memoryForPrompt: null,
    policyBlock: "",
    budgetBlock: "",
    preopenBlock: "",
    promptBudget: null,
    buyDay: { buys: [] },
    filledExchanges: new Set(),
    memoryHaltActive: false,
    memoryHaltReason: null,
    initialHeldPositions: [],
    /** Held names with their sector and USD value, for the walk's sector cap. */
    sectorHoldings: [],
    /** False for an exchange the broker does not carry; undefined when every one is tradable. */
    canTradeSymbol: undefined,
    traderPolicy: buildTraderCyclePolicy({}, { pinHeatmapView: false }),
    boardSymbols: [],
    heldSymbolList: [],
    workingSymbolList: [],
    initialOpenOrders: [],
    livePositionsLoaded: false,
    liveAccountSummary: null,
    readinessSymbol: null,
    savedPicks: readPicks(),
    prep: { entries: [] },
    caseReceipt: "",
    dossierBlock: "",
    resumeFingerprints: [],
    screenExpired: false,
    /** The cycle's Buydy API data provider: every market read goes through it. */
    market: null,
    indexDocs: [],
    indexLoad: { ok: false, count: 0, error: null },
    liveShock: null,
  };
}

/** Held, then working symbols: the names a new buy must not take. */
export function occupiedList(state) {
  return [...state.heldSymbolList, ...state.workingSymbolList];
}

/** The next trade's USD cap, or null before the account and budget are read. */
export function liveSeatUsd(state) {
  const equity = Number(
    state.liveAccountSummary?.netLiquidationUsd ?? state.promptBudget?.equityUsd
  );
  const cap = Number(state.promptBudget?.nextTradeCapUsd);
  if (!(equity > 0) || !(cap > 0)) return null;
  return cap;
}

/**
 * Bank size per pool. Every slate write must pass it: a write without it would cut the bank
 * back to the library default. Settings not read yet fall back to the hydrated env.
 */
export function slateSeats(state = null) {
  const settings = state?.strategySettings || resolveStrategySettingsFromEnv(process.env);
  return { stock: settings.stockSeats, etf: settings.etfSeats };
}

/** What can be bought now: held sectors, equity, and the exchanges the broker carries. */
export function buyBook(state) {
  return {
    sectorHoldings: state.sectorHoldings,
    equityUsd: state.liveAccountSummary?.netLiquidationUsd ?? null,
    canTradeSymbol: state.canTradeSymbol,
  };
}

/** Options every slate write in a cycle shares, so no write uses a different bank size. */
export function slateOptions(state) {
  const settings = state?.strategySettings || {};
  return {
    seats: slateSeats(state),
    seatUsd: liveSeatUsd(state),
    buyBook: buyBook(state),
    minSharedRounds: settings.minSharedRounds,
    benchMarginRounds: settings.benchMarginRounds,
  };
}

/** Memory halts that block buys. An expired IBKR session is handled by the session, not memory. */
export function memoryBlocksBuys(state) {
  return state.memoryHaltActive && state.memoryHaltReason !== "ibkr_expired";
}
