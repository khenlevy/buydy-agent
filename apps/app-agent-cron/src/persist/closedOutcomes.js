import logger from "@buydy/se-logger";
import {
  DEFAULT_VIEW_ID,
  journalAttribution,
  listJournalEntries,
  sellExitReasonCodes,
  verifiedClose,
} from "@buydy/se-agent";

const UNVERIFIED_LESSON = "close unverified — do not invent P&L";

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function upper(value) {
  return String(value || "").toUpperCase();
}

/**
 * A book sale is a verified close only. `Number(null)` is 0, so a missing
 * P&L must not be stored as a sale at zero.
 *
 * @param {Array<{ buydySymbol?: string, symbol?: string, realizedPnlUsd?: number|null }>} outcomes
 */
export function bookSalesFromOutcomes(outcomes) {
  const sales = [];
  for (const row of outcomes || []) {
    if (!isFiniteNumber(row?.realizedPnlUsd)) continue;
    const symbol = row.buydySymbol || row.symbol;
    if (!symbol) continue;
    const exitReasonCodes = sellExitReasonCodes(row.exitReasonCodes);
    sales.push({
      symbol,
      at: new Date().toISOString(),
      pnl: Math.round(row.realizedPnlUsd * 100) / 100,
      reason: exitReasonCodes[0] || null,
      reasonText: row.exitReason || null,
    });
  }
  return sales;
}

/**
 * The whole previous book disappeared and none of those names has a sell fill.
 * That is a broker switch or an empty snapshot, not a liquidation.
 *
 * @param {Array<{ symbol?: string }>} prevPositions
 * @param {Array<{ buydySymbol?: string, symbol?: string, realizedPnlUsd?: number|null }>} pricedCloses
 */
export function isUnverifiedBookWipe(prevPositions, pricedCloses) {
  const prevSymbols = (prevPositions || []).map((row) => upper(row?.symbol)).filter(Boolean);
  if (prevSymbols.length < 2) return false;
  const closedSymbols = new Set(
    (pricedCloses || []).map((row) => upper(row?.buydySymbol || row?.symbol)).filter(Boolean)
  );
  const allGone = prevSymbols.every((symbol) => closedSymbols.has(symbol));
  if (!allGone) return false;
  return !(pricedCloses || []).some((row) => isFiniteNumber(row.realizedPnlUsd));
}

function quantity(row) {
  const n = Number(row?.qty ?? row?.quantity);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The same holding under a new name: the IBKR contract id matches, or (a saved row from before
 * the id was stored) exactly one newly named holding has the same quantity. A name change is
 * not a sale; treating it as one closed the agent's notes on holdings it still owned.
 *
 * @param {object} prev stored position
 * @param {object[]} nextPositions
 * @param {Set<string>} prevKeys symbols in the stored book
 */
export function renamedHolding(prev, nextPositions, prevKeys) {
  const conid = Number(prev?.conid);
  if (Number.isFinite(conid) && conid > 0) {
    const sameContract = nextPositions.find((row) => Number(row?.conid) === conid);
    if (sameContract) return sameContract;
  }
  const qty = quantity(prev);
  if (qty == null) return null;
  const candidates = nextPositions.filter(
    (row) => !prevKeys.has(row?.symbol) && quantity(row) === qty
  );
  return candidates.length === 1 ? candidates[0] : null;
}

/** Whether the stored book was last written from a verified read (legacy memory: its flag). */
function prevBaselineVerified(prev) {
  if (typeof prev?.closeBaselineVerified === "boolean") return prev.closeBaselineVerified;
  return prev?.positionsVerified === true;
}

/**
 * Whether this pass may compare the stored book with the live one to find sales.
 * A pass that cannot read the broker keeps the stored book unchanged, so the last verified
 * list stays a valid baseline across any run of unreadable passes. Only a broker switch, or a
 * book never verified since, blocks detection. A blocked check is logged with its reason.
 *
 * @param {{ prev: object, book: { skipLiveBrokerSnapshot: boolean }, marks: { bookChanged: boolean } }} input
 * @returns {{ canDetectCloses: boolean, reason: string|null }}
 */
export function closeDetectionGate({ prev, book, marks }) {
  let reason = null;
  if (book.skipLiveBrokerSnapshot) reason = "broker_unreadable";
  else if (marks.bookChanged) reason = "broker_switched";
  else if (!prevBaselineVerified(prev)) reason = "no_verified_baseline";
  if (reason && reason !== "broker_unreadable") {
    logger.info("sale detection skipped this pass; the live book only replaces the stored one", {
      action: "closeDetectionSkipped",
      reason,
      storedPositions: Array.isArray(prev?.openPositions) ? prev.openPositions.length : 0,
    });
  }
  return { canDetectCloses: reason == null, reason };
}

/**
 * Stored after this pass: true when the stored book is the last verified read. A pass that
 * could not read the broker keeps the stored book, so it keeps the previous value.
 */
export function closeBaselineVerifiedAfter({ prev, book, marks }) {
  if (marks.bookChanged) return false;
  if (book.skipLiveBrokerSnapshot) return prevBaselineVerified(prev);
  return true;
}

/** The stored position's quantity and USD average cost: the cost basis when the buy fill is gone. */
function storedCostBasis(prev) {
  const qty = quantity(prev);
  const avgCostUsd = Number(prev?.avgCost);
  return qty != null && Number.isFinite(avgCostUsd) && avgCostUsd > 0 ? { qty, avgCostUsd } : null;
}

/** Stored positions missing from the new book, with P&L left null until a fill verifies it. */
function detectClosedOutcomes(prevPositions, nextPositions) {
  const nextKeys = new Set(nextPositions.map((p) => p.symbol));
  const prevKeys = new Set(prevPositions.map((p) => p.symbol));
  const outcomes = [];
  for (const prev of prevPositions) {
    if (!prev.symbol || nextKeys.has(prev.symbol)) continue;
    const renamed = renamedHolding(prev, nextPositions, prevKeys);
    if (renamed) {
      logger.info("held position changed name; not a sale", {
        action: "closeDetectionSkipped",
        reason: "holding_renamed",
        symbol: prev.symbol,
        nextSymbol: renamed.symbol,
        conid: prev.conid ?? renamed.conid ?? null,
      });
      continue;
    }
    outcomes.push({
      buydySymbol: prev.symbol,
      storedPosition: storedCostBasis(prev),
      payload: {
        entry: prev.avgCost,
        exit: null,
        holdingHours: null,
        realizedPnlUsd: null,
        rMultiple: null,
        lessonOneLiner: UNVERIFIED_LESSON,
      },
    });
  }
  return outcomes;
}

const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;

/**
 * The outcome priced from its SELL fills: realized USD P&L, the USD exit price, and the cost
 * the return is measured against. Unpriced when the fills cannot verify the close.
 */
function priceOutcome(outcome, fills) {
  const verified = verifiedClose(fills, outcome.buydySymbol, outcome.storedPosition);
  if (!verified || !isFiniteNumber(verified.realizedPnlUsd)) {
    return { ...outcome, realizedPnlUsd: null };
  }
  return {
    ...outcome,
    realizedPnlUsd: round2(verified.realizedPnlUsd),
    costBasisUsd: round2(verified.costBasisUsd),
    pnlBasis: verified.costBasis,
    payload: { ...outcome.payload, exit: round4(verified.exitPriceUsd) },
  };
}

/**
 * Closed positions with fill-verified P&L. A broker switch, a stale snapshot, or an unverified
 * whole-book wipe yields none.
 *
 * @param {{ canDetectCloses: boolean, prevPositions: object[]|undefined, mappedPositions: object[], fills: object[] }} input
 */
export function pricedCloses({ canDetectCloses, prevPositions, mappedPositions, fills }) {
  const detected = canDetectCloses
    ? detectClosedOutcomes(prevPositions || [], mappedPositions)
    : [];
  const priced = detected.map((outcome) => priceOutcome(outcome, fills));
  return isUnverifiedBookWipe(prevPositions, priced) ? [] : priced;
}

/**
 * For each close: the newest decision row (map by symbol), and the SELL thesis exit reason
 * written onto the outcome. Reads happen before this pass's decisions are journaled.
 *
 * @param {Array<object>} closed mutated: `exitReasonCodes`, `exitReason`
 * @param {{ userId: string, getDb?: Function }} journalOpts
 */
export async function readCloseContext(closed, journalOpts) {
  const lastDecisionBySymbol = new Map();
  for (const outcome of closed) {
    const rows = await listJournalEntries({
      ...journalOpts,
      kinds: ["decision"],
      symbol: outcome.buydySymbol,
      limit: 8,
    });
    lastDecisionBySymbol.set(outcome.buydySymbol, rows[0] || null);
    const thesisRows = await listJournalEntries({
      ...journalOpts,
      kinds: ["thesis"],
      symbol: outcome.buydySymbol,
      limit: 8,
    });
    const sellThesis = thesisRows.find((row) => upper(row?.payload?.side) === "SELL");
    const buyThesis = thesisRows.find((row) => upper(row?.payload?.side) === "BUY");
    outcome.thesisPayload = buyThesis?.payload || null;
    outcome.exitReasonCodes = sellExitReasonCodes(sellThesis?.payload?.reasonCodes);
    outcome.exitReason = sellThesis?.payload?.oneLiner || null;
  }
  return lastDecisionBySymbol;
}

function attributionFor(outcome, opportunities) {
  const known =
    (opportunities || []).find((row) => upper(row.symbol) === upper(outcome.buydySymbol)) || {};
  return journalAttribution({
    buydySymbol: outcome.buydySymbol,
    archetype: outcome.archetype || outcome.payload?.archetype || known.archetype,
    exchange: outcome.exchange || outcome.payload?.exchange || known.exchange,
    sector: outcome.sector || outcome.payload?.sector || known.sector,
    industry: outcome.industry || outcome.payload?.industry || known.industry,
  });
}

/**
 * The `outcome` journal payload for one close, linked to its last decision.
 *
 * @param {object} outcome
 * @param {object|null} linked newest decision row for the symbol
 * @param {Array<object>} opportunities stored slate, for attribution
 */
export function outcomePayload(outcome, linked, opportunities) {
  const realizedPnlUsd = isFiniteNumber(outcome.realizedPnlUsd) ? outcome.realizedPnlUsd : null;
  return {
    ...outcome.payload,
    ...attributionFor(outcome, opportunities),
    realizedPnlUsd,
    viewId: linked?.payload?.viewId || DEFAULT_VIEW_ID,
    reasonCodes: Array.isArray(linked?.payload?.reasonCodes) ? linked.payload.reasonCodes : [],
    exitReasonCodes: sellExitReasonCodes(outcome.exitReasonCodes),
    exitReason: outcome.exitReason || null,
    decisionId: linked?._id || null,
    ...(outcome.benchmarkAttribution ? { attribution: outcome.benchmarkAttribution } : {}),
    lessonOneLiner:
      realizedPnlUsd == null ? UNVERIFIED_LESSON : outcome.exitReason || "verified paper close",
  };
}

/** The policy-learner row for one journaled outcome. */
export function verifiedOutcomeRow(symbol, payload) {
  return {
    symbol,
    buydySymbol: symbol,
    realizedPnlUsd: payload.realizedPnlUsd,
    viewId: payload.viewId,
    reasonCodes: payload.reasonCodes,
    exitReasonCodes: payload.exitReasonCodes,
    exitReason: payload.exitReason,
    excessReturnPct: payload.attribution?.benchmarks?.global?.excessReturnPct ?? null,
    archetype: payload.archetype,
    exchange: payload.exchange,
    sector: payload.sector,
    industry: payload.industry,
  };
}
