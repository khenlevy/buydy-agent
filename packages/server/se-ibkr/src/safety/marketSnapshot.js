import { ibkrError } from "../shared/ibkrError.js";
import { hasMinorQuoteUnit } from "./currencyUnits.js";
import { explicitShareCap, resolveContractLotRules } from "./contractLots.js";
import { roundToIbkrTick } from "./tickRounding.js";

/** Snapshot field ids: last trade, bid, ask. */
export const SNAPSHOT_FIELD_LAST = "31";
export const SNAPSHOT_FIELD_BID = "84";
export const SNAPSHOT_FIELD_ASK = "86";
/** Market data availability. Its first letter is the timeline: R real time, D delayed, Z/Y frozen. */
export const SNAPSHOT_FIELD_AVAILABILITY = "6509";

/** A live/EOD ratio outside this band looks like a split or corporate action. */
const SPLIT_MISMATCH_MIN_RATIO = 0.45;
const SPLIT_MISMATCH_MAX_RATIO = 2.2;
/** BUY without a fair value may chase at most +12% over the stored EOD price. */
const DEFAULT_MAX_UPWARD_DRIFT_RATIO = 1.12;
/** BUY with a fair value needs at least 50% live upside. */
const MIN_LIVE_UPSIDE = 0.5;
const ASK_CROSS_RATIO = 1.005;
/** IBKR precaution o163: limit more than 3% from the reference price is refused. */
const IBKR_PRICE_BAND = 1.03;
/** o163 is accepted on a buy only this close to IBKR's own real-time price (Khen, 2026-12-31). */
const LIVE_PRICE_TOLERANCE = 0.01;

/**
 * Parses an IBKR `/iserver/marketdata/snapshot` price field (`31` last, `84` bid, `86` ask),
 * handling IBKR's documented `"C"` (previous close) and `"H"` (halted) prefixes.
 *
 * @param {unknown} raw
 * @returns {{ price: number|null, halted: boolean }}
 */
export function parseIbkrSnapshotField(raw) {
  if (raw == null) return { price: null, halted: false };
  const text = String(raw).trim().replace(/,/g, "");
  if (!text) return { price: null, halted: false };
  const halted = /^H/i.test(text);
  const cleaned = text.replace(/^[A-Za-z]+/, "");
  const num = Number(cleaned);
  return {
    price: Number.isFinite(num) && num > 0 ? num : null,
    halted,
  };
}

function readSnapshotFields(snapshotRow) {
  return {
    last: parseIbkrSnapshotField(snapshotRow[SNAPSHOT_FIELD_LAST]),
    bid: parseIbkrSnapshotField(snapshotRow[SNAPSHOT_FIELD_BID]),
    ask: parseIbkrSnapshotField(snapshotRow[SNAPSHOT_FIELD_ASK]),
  };
}

function quoteOf(fields) {
  return {
    last: fields.last.price,
    bid: fields.bid.price,
    ask: fields.ask.price,
  };
}

/** True when IBKR marks the quote as real time, not delayed, frozen or missing. */
export function isRealTimeSnapshot(snapshotRow) {
  return String(snapshotRow?.[SNAPSHOT_FIELD_AVAILABILITY] ?? "").startsWith("R");
}

/**
 * True when a limit is within 1% of IBKR's real-time last trade and ask (whichever it sent, at
 * least one). A delayed, frozen, halted or missing quote proves nothing: false.
 *
 * @param {number} limitPrice
 * @param {object|null} snapshotRow
 */
export function limitMatchesLiveQuote(limitPrice, snapshotRow) {
  if (!isRealTimeSnapshot(snapshotRow) || !(limitPrice > 0)) return false;
  const { last, bid, ask } = readSnapshotFields(snapshotRow);
  if (last.halted || bid.halted || ask.halted) return false;
  const prices = [last.price, ask.price].filter((price) => price > 0);
  return (
    prices.length > 0 &&
    prices.every((price) => Math.abs(limitPrice / price - 1) <= LIVE_PRICE_TOLERANCE)
  );
}

/**
 * A buy with a stored fair value uses the ask, then the last trade. The bid is
 * not a buy price: it makes the upside look larger than the price we would pay.
 */
function pickLiveReference(fields, side, hasFair) {
  if (hasFair) return fields.ask.price ?? fields.last.price;
  if (side === "BUY") return fields.ask.price ?? fields.last.price ?? fields.bid.price;
  return fields.bid.price ?? fields.last.price ?? fields.ask.price;
}

function assertNotSplitMismatch(liveRef, limitPrice) {
  const ratio = liveRef / limitPrice;
  if (ratio < SPLIT_MISMATCH_MIN_RATIO || ratio > SPLIT_MISMATCH_MAX_RATIO) {
    throw ibkrError(
      `IBKR market snapshot quote (${liveRef}) differs abnormally from stored Buydy reference (${limitPrice}); refusing order due to potential split/corporate-action mismatch.`,
      "IBKR_QUOTE_SPLIT_MISMATCH",
      409
    );
  }
  return ratio;
}

/**
 * With no live quote nothing confirms that a limit is in pence, cents or agorot, and a mistake is
 * 100 times off. A buy there waits for a quote. An exit is never held back.
 */
function assertBuyUnitConfirmed(side, contractInfo) {
  if (side !== "BUY" || !hasMinorQuoteUnit(contractInfo?.currency)) return;
  throw ibkrError(
    `IBKR returned no live quote to confirm the price unit of a ${contractInfo.currency} contract; refusing buy.`,
    "IBKR_PRICE_UNIT_UNCONFIRMED",
    409
  );
}

/** Price the anchored limit is rounded from, after the upside bar or chase band. */
function resolveAnchorSource({ liveRef, ratio, side, hasFair, fair, limitPrice, options }) {
  if (hasFair) {
    const liveUpside = (fair - liveRef) / liveRef;
    if (!(liveUpside >= MIN_LIVE_UPSIDE)) {
      throw ibkrError(
        `Live upside ${(liveUpside * 100).toFixed(1)}% is below the 50% DCF bar (fair ${fair} vs live ${liveRef}).`,
        "OPENING_GAP_BELOW_BAR",
        409
      );
    }
    return Math.min(liveRef * ASK_CROSS_RATIO, fair / (1 + MIN_LIVE_UPSIDE));
  }
  if (side === "BUY") {
    const maxUpward =
      Number(options.maxUpwardDriftRatio) > 0
        ? Number(options.maxUpwardDriftRatio)
        : DEFAULT_MAX_UPWARD_DRIFT_RATIO;
    if (ratio > maxUpward) {
      throw ibkrError(
        `IBKR live/delayed ask (${liveRef}) is +${Math.round((ratio - 1) * 1000) / 10}% above Buydy stored EOD price (${limitPrice}), exceeding valuation chase cap (+${Math.round((maxUpward - 1) * 100)}%).`,
        "IBKR_QUOTE_ABOVE_VALUATION_BAND",
        409
      );
    }
  }
  return liveRef;
}

/**
 * Keep a buy limit inside IBKR's 3% precaution. The reference is the last trade,
 * else the bid. The ask alone is not a reference: a wide ask is what trips o163.
 */
function capBuyToPriceBand(price, fields) {
  const anchor = fields.last.price > 0 ? fields.last.price : fields.bid.price;
  if (!(anchor > 0) || !(price > 0)) return price;
  return Math.min(price, anchor * IBKR_PRICE_BAND);
}

/** A BUY whose limit rose keeps the same notional: fewer shares, still on board lots. */
function resolveAnchoredQuantity({ aligned, anchoredLimit, rules, side, maxSharesPerOrder }) {
  if (!(side === "BUY" && anchoredLimit > aligned.limitPrice)) return aligned.quantity;
  const { lotSize, minSize } = resolveContractLotRules(rules);
  const cap = explicitShareCap(maxSharesPerOrder);
  const maxPresetShares =
    side === "BUY" && cap != null ? Math.max(lotSize, Math.trunc(cap)) : Number.POSITIVE_INFINITY;
  const maxBudgetQty = Math.floor((aligned.quantity * aligned.limitPrice) / anchoredLimit);
  const anchoredQty = Math.floor(Math.min(maxBudgetQty, maxPresetShares) / lotSize) * lotSize;
  if (anchoredQty < minSize || anchoredQty < 1) {
    throw ibkrError(
      `IBKR board-lot guard blocked order after live quote reconciliation (${anchoredLimit}): adjusted quantity (${anchoredQty}) is below minimum board lot (${minSize}).`,
      "IBKR_LOT_SIZE_EXCEEDS_BUDGET",
      400
    );
  }
  return anchoredQty;
}

function rescaleExitLegs(aligned, anchoredLimit, rules) {
  let { stopLossPrice, takeProfitPrice } = aligned;
  if (!aligned.singleLegOnly && aligned.limitPrice > 0) {
    const priceScale = anchoredLimit / aligned.limitPrice;
    if (stopLossPrice != null) {
      stopLossPrice = roundToIbkrTick(stopLossPrice * priceScale, rules);
    }
    if (takeProfitPrice != null) {
      takeProfitPrice = roundToIbkrTick(takeProfitPrice * priceScale, rules);
    }
  }
  return {
    stopLossPrice: aligned.singleLegOnly ? null : stopLossPrice,
    takeProfitPrice: aligned.singleLegOnly ? null : takeProfitPrice,
  };
}

/**
 * Reconciles an EOD-derived order limit price with IBKR's live/delayed market snapshot
 * (`31` last, `84` bid, `86` ask) so intraday drift since yesterday's close never trips
 * IBKR's 3% Percentage Constraint (`o163`) or blind-stale pricing, while strictly enforcing
 * Buydy's valuation upper band (`<= +12%` above stored EOD price on BUY) and risk notional ceiling.
 *
 * @param {ReturnType<typeof alignOrderToContractRules>} aligned
 * @param {object|null} snapshotRow
 * @param {object|null} contractInfo
 * @param {{ side?: string, maxSharesPerOrder?: number, maxUpwardDriftRatio?: number }} [options]
 */
export function reconcileOrderWithMarketSnapshot(
  aligned,
  snapshotRow = null,
  contractInfo = null,
  options = {}
) {
  const side = String(options.side || "BUY").toUpperCase();
  if (!aligned || !snapshotRow || typeof snapshotRow !== "object") {
    assertBuyUnitConfirmed(side, contractInfo);
    return { ...aligned, snapshotAnchored: false, snapshotQuote: null };
  }
  const fields = readSnapshotFields(snapshotRow);
  if (fields.last.halted || fields.bid.halted || fields.ask.halted) {
    throw ibkrError(
      "IBKR market snapshot reports instrument is halted ('H' prefix); refusing order.",
      "IBKR_INSTRUMENT_HALTED",
      409
    );
  }

  const fair = Number(options.fairValue ?? aligned.fairValue);
  const hasFair = side === "BUY" && Number.isFinite(fair) && fair > 0;
  const liveRef = pickLiveReference(fields, side, hasFair);
  const unanchored = {
    ...aligned,
    snapshotAnchored: false,
    snapshotQuote: quoteOf(fields),
  };

  if (liveRef == null || !(liveRef > 0) || !(aligned.limitPrice > 0)) {
    assertBuyUnitConfirmed(side, contractInfo);
    return unanchored;
  }

  const ratio = assertNotSplitMismatch(liveRef, aligned.limitPrice);
  const rules = contractInfo?.rules || {};
  const anchorSource = resolveAnchorSource({
    liveRef,
    ratio,
    side,
    hasFair,
    fair,
    limitPrice: aligned.limitPrice,
    options,
  });

  const banded = side === "BUY" ? capBuyToPriceBand(anchorSource, fields) : anchorSource;
  const anchoredLimit = roundToIbkrTick(banded, rules);
  if (!(anchoredLimit > 0)) {
    return unanchored;
  }

  const quantity = resolveAnchoredQuantity({
    aligned,
    anchoredLimit,
    rules,
    side,
    maxSharesPerOrder: options.maxSharesPerOrder,
  });

  return {
    ...aligned,
    quantity,
    limitPrice: anchoredLimit,
    ...rescaleExitLegs(aligned, anchoredLimit, rules),
    snapshotAnchored: true,
    snapshotQuote: quoteOf(fields),
  };
}
