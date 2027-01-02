import { BUY_QUALITY_CASH_IDS, MIN_DCF_UPSIDE } from "../buyQualityBar.js";
import { cashQualityFromReadings } from "../cashQualityLabel.js";
import { formatOpportunityThesis } from "../../journal/opportunitySlate.js";
import { buildEntrySnapshot } from "../strategy/entrySnapshot.js";
import { finiteReading } from "../../shared/numbers.js";
import { round4 } from "../../shared/rounding.js";
import { upperText } from "../../shared/text.js";
import { usdAtr, usdTechnical } from "../portfolio/usdTechnicals.js";

const MAX_ORDER_THESIS_CHARS = 260;
const STORED_DCF_QUALITIES = new Set(["HIGH", "LOW", "N/A"]);

/** Broker refusals that end this name's buy without failing the pass. Reported lower-cased. */
export const BROKER_BUY_REFUSAL_CODES = Object.freeze(
  new Set([
    "IBKR_CONID_UNRESOLVED",
    "IBKR_LOT_SIZE_EXCEEDS_BUDGET",
    "IBKR_WHATIF_REJECTED",
    "IBKR_EXCHANGE_MARKET_DATA_REQUIRED",
    "IBKR_QUOTE_ABOVE_VALUATION_BAND",
    "OPENING_GAP_BELOW_BAR",
    "IBKR_QUOTE_SPLIT_MISMATCH",
    "IBKR_INSTRUMENT_HALTED",
    "IBKR_ORDER_WARNING_REFUSED",
    "IBKR_DUPLICATE_ORDER_COOLDOWN",
    "IBKR_ORDER_REJECTED",
    "IBKR_VENUE_REFUSED",
  ])
);

export function isBrokerBuyRefusal(error) {
  return BROKER_BUY_REFUSAL_CODES.has(error?.code);
}

/** The DCF on the freshly read company document, or an empty object. */
function storedDcf(company) {
  return company?.metrics?.valuationDCF || company?.models?.dcf || {};
}

/** Fresh DCF upside: the valuation itself, else the catalog metric. */
function storedUpside(company) {
  return (
    finiteReading(storedDcf(company).upsidePct) ??
    finiteReading(company?.metrics?.ValuationDCF_Upside)
  );
}

/**
 * Buy-bar signs from the freshly read company document. A stored reading replaces the seat's:
 * a seat can be days old, and its valuation may have been recalculated since. A sign the
 * document lacks keeps the seat's value.
 */
function signsWithStoredReadings(row, company) {
  const metrics = company?.metrics || {};
  const signs = { ...(row?.signs || {}) };
  for (const id of BUY_QUALITY_CASH_IDS) {
    const stored = finiteReading(metrics[id]);
    if (stored != null) signs[id] = stored;
  }
  const upside = storedUpside(company);
  if (upside != null) signs.ValuationDCF_Upside = upside;
  return signs;
}

/**
 * Codes for the fresh DCF readings that are present and fail the buy bar. Empty when the bar is
 * missed only because a reading is missing. Reads the company document only, never the seat.
 *
 * @param {object} row
 * @param {object|null} company
 * @returns {string[]}
 */
export function failedStoredDcfReasons(row, company) {
  if (row?.type === "etf") return [];
  const dcf = storedDcf(company);
  const quality = upperText(dcf.quality);
  const reasonCode = dcf.metadata?.reasonCode ?? dcf.reasonCode ?? null;
  const upside = storedUpside(company);
  const reasons = [];
  if (quality && quality !== "HIGH" && reasonCode !== "MISSING_DATA") {
    reasons.push("dcf_quality_below_bar");
  }
  if (upside != null && upside < MIN_DCF_UPSIDE) reasons.push("dcf_upside_below_bar");
  return reasons;
}

/** True when the seat's own DCF upside is below the bar. Such a name waits for research. */
export function seatUpsideBelowBar(row) {
  if (row?.type === "etf") return false;
  const upside = finiteReading(row?.signs?.ValuationDCF_Upside ?? row?.upsidePct);
  return upside != null && upside < MIN_DCF_UPSIDE;
}

/**
 * The seat row with its buy-bar readings taken from the freshly read company document.
 *
 * @param {object} row
 * @param {object|null} company
 */
export function rowWithStoredBar(row, company) {
  const metrics = company?.metrics || {};
  const dcf = storedDcf(company);
  const signs = signsWithStoredReadings(row, company);
  const quality = String(dcf.quality || row?.dcfQuality || "").toUpperCase();
  const industry = company?.company?.industry || company?.industry || row?.industry || null;
  return {
    ...row,
    signs,
    dcfQuality: STORED_DCF_QUALITIES.has(quality) ? quality : row?.dcfQuality,
    upsidePct: finiteReading(signs.ValuationDCF_Upside) ?? row?.upsidePct ?? null,
    cashQuality:
      metrics.cashQuality ||
      row?.cashQuality ||
      cashQualityFromReadings({ industry, metrics }, signs),
  };
}

/** One-line order thesis, clipped to the broker note limit. */
export function buildOrderThesis(row, sizing, budget) {
  const base = formatOpportunityThesis(row).replace(/^Thesis:\s*/, "");
  const rr = sizing?.rewardToRiskRatio != null ? ` · R:R ${sizing.rewardToRiskRatio}` : "";
  const rem =
    budget?.nextTradeCapUsd != null
      ? ` · Next cap $${Math.round(budget.nextTradeCapUsd)} (cash floor is not a target)`
      : "";
  const text = `BUY ${upperText(row?.symbol)}: ${base}${rr}${rem}`.trim();
  return text.length > MAX_ORDER_THESIS_CHARS
    ? `${text.slice(0, MAX_ORDER_THESIS_CHARS - 3).trimEnd()}…`
    : text;
}

/**
 * Whether the analyst consensus target may cap this order's take-profit. Until 2027-01-02 the
 * scanner had the target for US stocks only, so only dollar-quoted orders were ever capped by
 * it. Non-US targets now exist too (median 5% to 41% above the price by exchange); in a replay
 * of 505 past picks a take-profit that close cut the six-month result by about 4 points (15.4%
 * to 10.4-11.6% per buy), so they stay out of the plan until the owner decides on the cap.
 */
function analystCapApplies(priceCurrency) {
  return String(priceCurrency || "USD").toUpperCase() === "USD";
}

/** Stored inputs for clampTradePlan. Never a model price. */
export function tradePlanInput({ company, row, limitPrice, fairValue, priceCurrency, fxToUsd }) {
  const analystUpside = analystCapApplies(priceCurrency)
    ? finiteReading(company?.metrics?.AnalystTargetUpside)
    : null;
  // Technicals are stored in the listing currency; the plan is in USD like `limitPrice`.
  const usdPrice = { limitPrice, priceCurrency, fxToUsd };
  return {
    entryPrice: limitPrice,
    atr14: usdAtr(company, usdPrice),
    dcfFairValue: fairValue,
    analystTargetPrice:
      analystUpside != null && limitPrice > 0 ? limitPrice * (1 + analystUpside) : null,
    week52High: usdTechnical(company, usdPrice, "52WeekHigh"),
    etf: String(row?.type || company?.type || "").toLowerCase() === "etf",
  };
}

/** Short names of the plan inputs, for a `trade_plan_unavailable` receipt. */
export function planInputsSummary(planInput) {
  return {
    entry: planInput.entryPrice,
    atr14: planInput.atr14,
    fair: planInput.dcfFairValue,
    week52: planInput.week52High,
    analyst: planInput.analystTargetPrice,
    etf: planInput.etf === true,
  };
}

/**
 * Native-currency stop and target from the USD bracket ratios. A stored native
 * fair value above the native entry is the target when present.
 */
export function nativeBracketPrices(baseOrder, { limitPrice, nativeLimitPrice, nativeFairValue }) {
  if (nativeLimitPrice == null) return { nativeStopLossPrice: null, nativeTakeProfitPrice: null };
  const ratio = (price) => (price != null && limitPrice > 0 ? price / limitPrice : null);
  const stopRatio = ratio(baseOrder.stopLossPrice);
  const tpRatio = ratio(baseOrder.takeProfitPrice);
  let nativeTakeProfitPrice = null;
  if (nativeFairValue != null && nativeFairValue > nativeLimitPrice) {
    nativeTakeProfitPrice = nativeFairValue;
  } else if (tpRatio != null) {
    nativeTakeProfitPrice = round4(nativeLimitPrice * tpRatio);
  }
  return {
    nativeStopLossPrice: stopRatio != null ? round4(nativeLimitPrice * stopRatio) : null,
    nativeTakeProfitPrice,
  };
}

/** Bracket order for the sized quantity, with native-currency prices and the order thesis. */
export function buildBuyOrder({ stored, book, sizing, decisionInputs }) {
  const { price, row } = stored;
  const thesis = buildOrderThesis(row, sizing.sized.sizing, book.budget);
  const baseOrder = sizing.sized.readyOrderPayload;
  const { nativeStopLossPrice, nativeTakeProfitPrice } = nativeBracketPrices(baseOrder, price);
  return {
    ...baseOrder,
    quantity: sizing.quantity,
    isin: decisionInputs.isin,
    ...(decisionInputs.identity ? { identity: decisionInputs.identity } : {}),
    priceCurrency: price.priceCurrency || "USD",
    nativeLimitPrice: price.nativeLimitPrice,
    nativeStopLossPrice,
    nativeTakeProfitPrice,
    nativeFairValue: price.nativeFairValue,
    priceValidatedByBuydy: true,
    thesis,
  };
}

function finitePositiveOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Thesis journal row after the broker accepted the order. Best-effort.
 * `entryPrice` and the planned levels stay in the stored (USD) units the exit checks read;
 * the `broker*` prices are what IBKR actually holds after live-quote anchoring (native units).
 */
export async function saveBuyThesis(
  input,
  { symbol, row, order, limitPrice, now, fill, company, price, sizing }
) {
  if (typeof input.saveThesis !== "function") return;
  try {
    await input.saveThesis({
      brokerLimitPrice: finitePositiveOrNull(fill?.limitPrice),
      brokerStopLossPrice: finitePositiveOrNull(fill?.stopLossPrice),
      brokerTakeProfitPrice: finitePositiveOrNull(fill?.takeProfitPrice),
      priceCurrency: fill?.currency || order.priceCurrency || null,
      buydySymbol: symbol,
      side: "BUY",
      dcfQuality: row.dcfQuality || null,
      upsidePct: finiteReading(row.signs?.ValuationDCF_Upside ?? row.upsidePct),
      oneLiner: order.thesis,
      plannedStopLoss: order.stopLossPrice ?? null,
      plannedTakeProfit: order.takeProfitPrice ?? null,
      entryPrice: limitPrice,
      entryAt: now.toISOString(),
      entryFairValue: finiteReading(price?.fairValue),
      // A new buy starts its own peak: an older row's peak must not sell it. A top-up saves no thesis.
      highWaterPrice: limitPrice,
      highWaterAt: now.toISOString(),
      trailingActive: false,
      trailingActivatedAt: null,
      trailingStop: null,
      entrySnapshot: buildEntrySnapshot({ company, row, price, sizing, now }),
      status: "open",
    });
  } catch {
    /* thesis journal persistence is best-effort after fill */
  }
}
