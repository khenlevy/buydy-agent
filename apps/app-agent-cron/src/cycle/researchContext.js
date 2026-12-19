import logger from "@buydy/se-logger";
import {
  attachPostSnapshotDisclosures,
  beginResearchPass,
  formatResearchPass,
  listJournalEntries,
  loadSeatLiquidityBySymbol,
  seatCase,
} from "@buydy/se-agent";
import { composeDossierBlock, journalSince, loadIndexSnapshot } from "../dossierContext.js";
import { readOpenMarketBuyDayState } from "../openMarketBuyDayFile.js";
import { dossierLinesForSymbol, loadOpportunityIndex } from "../opportunityIndex.js";
import { readPicks } from "../picksFile.js";
import { recordSlate } from "../researchSlate.js";
import { recordBenched } from "./benchSprint.js";
import { occupiedList, slateOptions, slateSeats } from "./cycleState.js";

const DOSSIER_JOURNAL_KINDS = ["outcome", "order", "review", "decision"];

async function marketDatabase() {
  const { getAgentStateDb } = await import("@buydy/se-agent");
  return getAgentStateDb();
}

function errorText(err) {
  return err?.message || String(err);
}

/** Connect to markets_data and load the opportunity index. A failure is recorded, not thrown. */
export async function loadIndex(state) {
  try {
    state.marketDb = await marketDatabase();
    state.indexDocs = await loadOpportunityIndex(state.marketDb, new Date());
    state.indexLoad = { ok: true, count: state.indexDocs.length, error: null };
  } catch (err) {
    state.indexDocs = [];
    state.indexLoad = { ok: false, count: 0, error: errorText(err) };
  }
}

/** Live price-shock poll for held IBKR names while the session can trade. */
export async function pollLiveShock(state, { canTrade, session, broker }) {
  if (!canTrade || !state.marketDb || session.broker !== "ibkr") return;
  try {
    const { maybePollLiveShock } = await import("../liveShockPoll.js");
    state.liveShock = await maybePollLiveShock({
      now: new Date(),
      db: state.marketDb,
      broker,
      positions: state.initialHeldPositions,
      sessionReady: true,
    });
  } catch (err) {
    state.liveShock = { error: errorText(err) };
    logger.business("[app-agent-cron] live-shock-warn", {
      error: state.liveShock.error,
    });
  }
}

/**
 * Stamp ADV, USD cap, USD price, and current readings for the names already on the board.
 * Each fund is read in its seated label. A failed lookup leaves them unstamped.
 */
export async function stampBoardLiquidity(state) {
  const symbols = (state.savedPicks?.opportunities || [])
    .map((row) => String(row?.symbol || "").toUpperCase())
    .filter(Boolean);
  if (!symbols.length || !state.marketDb) {
    state.seatLiquidity = state.seatLiquidity || {};
    return;
  }
  try {
    const etfLabels = Object.fromEntries(
      (state.savedPicks?.opportunities || [])
        .filter((row) => row?.type === "etf" && row.etfLabel)
        .map((row) => [String(row.symbol).toUpperCase(), row.etfLabel])
    );
    state.seatLiquidity = await loadSeatLiquidityBySymbol(state.marketDb, symbols, { etfLabels });
  } catch (err) {
    state.seatLiquidity = {};
    logger.business("[app-agent-cron] seat-liquidity-warn", {
      action: "stampBoardLiquidity",
      reason: "lookup_failed",
      error: errorText(err),
    });
  }
}

/**
 * Seat a case on the board (open or close). When the board changes, picks.json and the
 * board symbols in `state` are rewritten.
 *
 * @param {object} state cycle state (mutated)
 * @returns {(caseDoc: object, mode: 'open'|'close') => { changed: boolean, opportunities: object[] }}
 */
export function createApplySeat(state) {
  return (caseDoc, mode) => {
    const occupied = occupiedList(state);
    const seated = seatCase(caseDoc, readPicks().opportunities, occupied, {
      ...slateOptions(state),
      mode,
      liquidityBySymbol: state.seatLiquidity || null,
    });
    if (!seated.changed) return { changed: false, opportunities: seated.opportunities };
    const recorded = recordSlate({ slate: seated, occupied, allowEmpty: seated.allowEmpty });
    state.savedPicks = recorded.picks;
    state.boardSymbols = recorded.boardSymbols;
    try {
      recordBenched(state, seated.benched, { board: recorded.opportunities });
    } catch (err) {
      logger.business("[app-agent-cron] bench-write-warn", {
        action: "recordBenched",
        reason: "bench_write_failed",
        error: errorText(err),
      });
    }
    return { changed: true, opportunities: recorded.opportunities };
  };
}

function readBuyDay(state) {
  state.buyDay = readOpenMarketBuyDayState();
  state.filledExchanges = new Set(
    (state.buyDay.buys || [])
      .map((row) => String(row?.exchange || "").toUpperCase())
      .filter(Boolean)
  );
}

function heldSectors(positions) {
  return positions
    .filter((row) => row?.sector)
    .map((row) => ({
      sector: row.sector,
      marketValueUsd: Number(row.marketValue ?? row.valueUsd ?? 0) || 0,
    }));
}

/** Attach filings that landed after the snapshot and save the case. Best-effort. */
async function attachLateDisclosures(state, researchStore, begun) {
  try {
    if (!state.marketDb) state.marketDb = await marketDatabase();
    begun.case = await attachPostSnapshotDisclosures(state.marketDb, begun.case);
    if (typeof researchStore.saveCase === "function") {
      await researchStore.saveCase(begun.case);
    }
  } catch {
    /* a missing disclosure read leaves the case without a plunge regime */
  }
}

/** Index dossier, index snapshot, and recent journal rows for the open case. "" on failure. */
async function dossierFor(state, symbol) {
  try {
    const lines = await dossierLinesForSymbol(state.marketDb, state.indexDocs, symbol);
    const key = String(symbol || "").toUpperCase();
    const indexDoc = (Array.isArray(state.indexDocs) ? state.indexDocs : []).find(
      (row) => String(row?.symbol || "").toUpperCase() === key
    ) || { symbol: key, dossierLines: lines };
    const indexSnapshot = await loadIndexSnapshot(state.marketDb, indexDoc.exchange);
    const journalEntries = await listJournalEntries({
      since: journalSince(),
      kinds: DOSSIER_JOURNAL_KINDS,
      limit: 80,
    }).catch(() => []);
    const dossierLines = composeDossierBlock(
      { ...indexDoc, dossierLines: lines.length ? lines : indexDoc.dossierLines },
      { indexSnapshot, journalEntries }
    );
    return dossierLines.length ? dossierLines.join("\n") : "";
  } catch {
    return "";
  }
}

function applyPass(state, pass) {
  state.caseReceipt = pass.text;
  state.comparison = pass.comparison || "";
  state.caseOpen = pass.caseOpen === true;
  state.screenExpired = pass.screenExpired;
  state.resumeFingerprints = pass.resumeFingerprints;
}

async function beginPassInto(state, { researchStore, canTrade, applySeat }) {
  readBuyDay(state);
  const begun = await beginResearchPass(researchStore, new Date(), canTrade, {
    untilStop: true,
    skipSymbols: [...state.boardSymbols, ...state.heldSymbolList, ...state.workingSymbolList],
    holdings: heldSectors(state.initialHeldPositions),
    equityUsd: state.liveAccountSummary?.netLiquidationUsd ?? null,
    indexDocs: state.indexDocs,
    filledExchanges: state.filledExchanges,
    buysToday: state.buyDay.buys?.length || 0,
    deployedPct: state.promptBudget?.deployedPct ?? null,
  });
  if (begun?.case) {
    await attachLateDisclosures(state, researchStore, begun);
    applySeat(begun.case, "open");
    const dossier = await dossierFor(state, begun.case.symbol);
    if (dossier) state.dossierBlock = dossier;
  }
  applyPass(
    state,
    formatResearchPass(begun, state.savedPicks.opportunities || [], new Date(), slateSeats(state))
  );
}

/**
 * Open (or resume) the research case for this pass and fill the case receipt, comparison,
 * and dossier in `state`. A failure is logged and leaves the receipt empty.
 */
export async function beginCyclePass(state, input) {
  try {
    await beginPassInto(state, input);
  } catch (err) {
    logger.business("[app-agent-cron] research-store-warn", {
      error: errorText(err),
    });
  }
}
