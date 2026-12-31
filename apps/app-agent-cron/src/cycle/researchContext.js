import logger from "@buydy/se-logger";
import {
  attachPostSnapshotDisclosures,
  beginResearchPass,
  formatResearchPass,
  listJournalEntries,
  provisionalSeatSymbols,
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

function errorText(err) {
  return err?.message || String(err);
}

/**
 * Load the opportunity index from the Buydy API (`state.market`, the cycle's API data provider).
 * The agent never opens product Mongo. A failure is recorded, not thrown.
 */
export async function loadIndex(state) {
  try {
    if (!state.market) throw new Error("market_reader_missing: no Buydy API data provider");
    state.indexDocs = await loadOpportunityIndex(state.market, new Date());
    state.indexLoad = { ok: true, count: state.indexDocs.length, error: null };
  } catch (err) {
    state.indexDocs = [];
    state.indexLoad = { ok: false, count: 0, error: errorText(err) };
  }
}

/** Live price-shock poll for held IBKR names while the session can trade. */
export async function pollLiveShock(state, { canTrade, session, broker }) {
  if (!canTrade || !state.market || session.broker !== "ibkr") return;
  const { applyLiveShockMarks, maybePollLiveShock } = await import("../liveShockPoll.js");
  try {
    state.liveShock = await maybePollLiveShock({
      now: new Date(),
      market: state.market,
      broker,
      sessionReady: true,
    });
  } catch (err) {
    state.liveShock = { error: errorText(err) };
    logger.warn("[agent] live-shock poll failed", {
      action: "liveShockPollFailed",
      reason: err?.reason || "poll_failed",
      statusCode: err?.statusCode ?? null,
      error: state.liveShock.error,
    });
  }
  // Marks from earlier polls stay in force until they expire, even on a skipped poll.
  state.indexDocs = applyLiveShockMarks(state.indexDocs, new Date());
}

/**
 * Stamp ADV, USD cap, USD price, and current readings for the names already on the board.
 * Each fund is read in its seated label. A failed lookup leaves them unstamped.
 */
export async function stampBoardLiquidity(state) {
  const symbols = (state.savedPicks?.opportunities || [])
    .map((row) => String(row?.symbol || "").toUpperCase())
    .filter(Boolean);
  if (!symbols.length || typeof state.market?.readSeatReadings !== "function") {
    state.seatLiquidity = state.seatLiquidity || {};
    return;
  }
  try {
    const etfLabels = Object.fromEntries(
      (state.savedPicks?.opportunities || [])
        .filter((row) => row?.type === "etf" && row.etfLabel)
        .map((row) => [String(row.symbol).toUpperCase(), row.etfLabel])
    );
    state.seatLiquidity = await state.market.readSeatReadings(symbols, {
      etfLabels,
    });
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
    const recorded = recordSlate({
      slate: seated,
      occupied,
      allowEmpty: seated.allowEmpty,
    });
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

/**
 * Count filings that landed after the metric snapshot, through the Buydy API, and save the case.
 * A failed read leaves the case without a count, so no plunge regime is claimed, and is logged.
 */
async function attachLateDisclosures(state, researchStore, begun) {
  try {
    begun.case = await attachPostSnapshotDisclosures(state.market, begun.case);
    if (typeof researchStore.saveCase === "function") {
      await researchStore.saveCase(begun.case);
    }
  } catch (err) {
    logger.warn("[agent] filings after the metric snapshot not attached", {
      action: "postSnapshotFilingsUnread",
      reason: "attach_failed",
      symbol: begun.case?.symbol || null,
      error: errorText(err),
    });
  }
}

/** Index dossier, index snapshot, and recent journal rows for the open case. "" on failure. */
async function dossierFor(state, symbol) {
  try {
    const lines = await dossierLinesForSymbol(state.market, state.indexDocs, symbol);
    const key = String(symbol || "").toUpperCase();
    const indexDoc = (Array.isArray(state.indexDocs) ? state.indexDocs : []).find(
      (row) => String(row?.symbol || "").toUpperCase() === key
    ) || {
      symbol: key,
      dossierLines: lines,
    };
    const indexSnapshot = await loadIndexSnapshot(state.market, indexDoc.exchange);
    const journalEntries = await listJournalEntries({
      since: journalSince(),
      kinds: DOSSIER_JOURNAL_KINDS,
      limit: 80,
    }).catch(() => []);
    const dossierLines = composeDossierBlock(
      {
        ...indexDoc,
        dossierLines: lines.length ? lines : indexDoc.dossierLines,
      },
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
    provisionalSymbols: provisionalSeatSymbols(state.savedPicks?.opportunities),
    holdings: heldSectors(state.initialHeldPositions),
    equityUsd: state.liveAccountSummary?.netLiquidationUsd ?? null,
    indexDocs: state.indexDocs,
    filledExchanges: state.filledExchanges,
    buysToday: state.buyDay.buys?.length || 0,
    deployedPct: state.promptBudget?.deployedPct ?? null,
    maxDeployedPct: state.promptBudget?.maxDeployedPct ?? null,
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
