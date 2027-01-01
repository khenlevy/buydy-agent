import { evaluateThesisDelta } from "../thesisDelta.js";
import { finitePositive, finiteReading } from "../../shared/numbers.js";
import { resolveExitPrice } from "./exitPrice.js";
import { collectExitSignals } from "./holdingExitChecks.js";
import { classifyWorkingSellOrders } from "./workingExitOrders.js";
import { holdingDaysHeld, ratchetPlannedStop, stopDistancePct } from "./holdingTimeline.js";
import { resolvePositionQuantity, resolvePositionSymbol } from "./positionReadings.js";
import { fmtNum, fmtPct } from "./promptNumbers.js";
import { splitPriceFactor } from "./splitAdjust.js";
import { extractStoredCompanyPrice } from "./storedCompanyPrice.js";
import { isValuationWithheld, unconvertedValuation } from "./valuationCurrency.js";
import { usdAtr } from "./usdTechnicals.js";
import { winnerRule } from "./winnerRule.js";

/** Days held before a HOLD should flag `rethesis_due` for DCF refresh (not an auto-sell). */
export const RETHESIS_DAYS = 30;

function isUsd(currency) {
  return !currency || currency === "USD";
}

function brokerPrice(position) {
  return finitePositive(position.marketPrice ?? position.mkt);
}

/** Stored price first; the broker mark only for a USD position. */
function resolveReferencePrice(storedPrice, position, posCurrency) {
  const usdMark = isUsd(posCurrency) ? brokerPrice(position) : null;
  return storedPrice ?? usdMark ?? null;
}

/**
 * Stop, target, fair value, and entry in post-split price units, plus the ratcheted stop.
 * ATR is converted to the same USD units as the reference price before it moves a stop.
 */
function resolveHoldingLevels({ company, position, thesisPayload, price, referencePrice }) {
  const splitFactor = splitPriceFactor(company?.splitsDividends, thesisPayload.entryAt);
  const applySplit = (value) =>
    splitFactor != null && value != null ? value * splitFactor : value;
  const plannedStop = applySplit(finitePositive(thesisPayload.plannedStopLoss ?? position.sl));
  const entryPrice = applySplit(finitePositive(thesisPayload.entryPrice));
  const atrUsd = usdAtr(company, {
    limitPrice: referencePrice,
    priceCurrency: price.priceCurrency,
    fxToUsd: price.fxToUsd,
  });
  const ratcheted = ratchetPlannedStop({
    entryPrice,
    lastPrice: referencePrice,
    plannedStop,
    atr14: atrUsd,
  });
  return {
    splitFactor,
    entryPrice,
    atrUsd,
    activeStop: ratcheted.stop,
    stopMoved: ratcheted.moved,
    plannedTarget: applySplit(finitePositive(thesisPayload.plannedTakeProfit ?? position.tp)),
    splitFairValue: applySplit(price.fairValue),
  };
}

/** Every stored reading the exit checks and the hold summary read. */
function readHolding(input, symbol, quantity, now) {
  const position = input.position || {};
  const company = input.company || null;
  const metrics = company?.metrics || {};
  const dcf = metrics.valuationDCF || company?.models?.dcf || null;
  const price = extractStoredCompanyPrice(company);
  const posCurrency = String(position.currency || "").toUpperCase();
  const referencePrice = resolveReferencePrice(price.limitPrice, position, posCurrency);
  const exitPrice = resolveExitPrice({
    position,
    currency: posCurrency,
    storedPrice: price.limitPrice,
  });
  const thesisPayload = input.thesis?.payload || input.thesis || {};
  // A withheld valuation, or one in the wrong currency, says nothing about the thesis: read it as missing.
  // The stop, the target and the cash checks still apply.
  const unconverted = unconvertedValuation(company);
  const withheld = isValuationWithheld(company);
  const unusable = Boolean(unconverted) || withheld;
  const quality = dcf?.quality && !unusable ? String(dcf.quality).toUpperCase() : "";
  const upside = unusable ? null : finiteReading(dcf?.upsidePct);
  const levels = resolveHoldingLevels({
    company,
    position,
    thesisPayload,
    price,
    referencePrice,
  });
  return {
    symbol,
    quantity,
    position,
    company,
    metrics,
    posCurrency,
    referencePrice,
    exitPrice: exitPrice.price,
    priceSource: exitPrice.source,
    rejectedLivePrice: exitPrice.rejectedLivePrice,
    now,
    thesisPayload,
    quality,
    upside,
    unconverted,
    withheld,
    dcfReasonCode: dcf?.reasonCode || dcf?.metadata?.reasonCode || null,
    nativeLimitPrice: price.nativeLimitPrice,
    priceCurrency: price.priceCurrency,
    delta: evaluateThesisDelta({
      thesis: input.thesis || null,
      currentDcf: { quality: quality || null, upsidePct: upside },
    }),
    ...levels,
    winner: winnerRule(
      {
        thesisPayload,
        position,
        price: exitPrice.price,
        entryPrice: levels.entryPrice,
        atr: levels.atrUsd,
        fairValue: unusable ? null : price.fairValue,
        splitFactor: levels.splitFactor,
        now,
      },
      input.strategy
    ),
  };
}

function sharedOrderFields(h) {
  return {
    priceCurrency: h.priceCurrency || h.posCurrency || "USD",
    isin: h.company?.listing?.isin || h.company?.company?.isin || null,
    referencePrice: h.referencePrice,
    plannedStopLoss: h.activeStop,
    stopMoved: h.stopMoved,
    checkedPrice: h.exitPrice,
    priceSource: h.priceSource,
    ...(h.rejectedLivePrice != null ? { rejectedLivePrice: h.rejectedLivePrice } : {}),
  };
}

const PRICE_EXIT_REASONS = new Set([
  "stop_loss_breached",
  "trailing_stop_breached",
  "take_profit_reached",
]);

/**
 * A stop or target hit on the live price is sold at that price, in both currencies. It is the
 * reference price too, or the slippage collar would refuse a fall from the stored close.
 */
function liveExitLimit(h, reasons) {
  if (h.priceSource !== "broker" || !reasons.some((reason) => PRICE_EXIT_REASONS.has(reason))) {
    return null;
  }
  const native = isUsd(h.posCurrency) ? h.exitPrice : finitePositive(h.position.nativeMarketPrice);
  return { limitPrice: h.exitPrice, nativeLimitPrice: native, referencePrice: h.exitPrice };
}

function sellVerdict(h, reasons, details) {
  // `marketPrice` is already in USD; a foreign order needs the mark in the listing currency.
  const nativeFallback =
    h.posCurrency && h.posCurrency !== "USD"
      ? finitePositive(h.position.nativeMarketPrice)
      : h.referencePrice;
  return {
    symbol: h.symbol,
    quantity: h.quantity,
    action: "SELL",
    reasons: [...new Set(reasons)],
    reasonText: `SELL ${h.symbol} (${h.quantity} sh): ${details.join("; ")}.`,
    limitPrice: h.referencePrice,
    nativeLimitPrice: h.nativeLimitPrice ?? nativeFallback,
    ...sharedOrderFields(h),
    ...liveExitLimit(h, reasons),
  };
}

function holdSummaryBits(h, { daysHeld, stopDist, rethesisDue }) {
  const bits = ["thesis intact"];
  const cashRoe = finiteReading(h.metrics.cashQuality?.cashRoe ?? h.metrics.CashROECurrent);
  if (h.quality) bits.push(`DCF ${h.quality}${h.upside != null ? ` ${fmtPct(h.upside)}` : ""}`);
  else if (h.unconverted) {
    bits.push(`DCF ignored (${h.unconverted.reported} statements read as ${h.unconverted.used})`);
  } else if (h.withheld) bits.push(`DCF withheld (${h.dcfReasonCode})`);
  else bits.push("no stored DCF break");
  if (cashRoe != null) bits.push(`CashROE ${fmtPct(cashRoe)}`);
  else bits.push("cash quality not negative");
  if (h.referencePrice != null) bits.push(`px ${fmtNum(h.referencePrice)}`);
  if (h.upside != null) bits.push(`upside ${fmtPct(h.upside)}`);
  if (stopDist != null) bits.push(`stop +${fmtNum(stopDist, 1)}%`);
  if (daysHeld != null) bits.push(`held ${Math.floor(daysHeld)}d`);
  if (rethesisDue) bits.push("rethesis due");
  if (h.winner?.trailStop != null) bits.push(`trailing stop ${fmtNum(h.winner.trailStop)}`);
  return bits;
}

/**
 * Plain readings a later step scores the holding with (USD price units; price changes and
 * DCF upside as fractions, 0.05 = 5%). Scoring is not done here, so a hold or sell never depends on it.
 */
function holdingReadings(h, now) {
  const daysHeld = holdingDaysHeld(h.position, h.thesisPayload, now);
  return {
    price: h.referencePrice ?? null,
    entryPrice: h.entryPrice ?? null,
    stop: h.activeStop ?? null,
    target: h.plannedTarget ?? null,
    atr: h.atrUsd ?? null,
    upside: h.upside ?? null,
    priceChange1M: finiteReading(h.metrics.PriceChange1M),
    priceChange3M: finiteReading(h.metrics.PriceChange3M),
    daysHeld: daysHeld != null ? Math.round(daysHeld * 10) / 10 : null,
  };
}

function holdVerdict(h, now, skipped = []) {
  const daysHeld = holdingDaysHeld(h.position, h.thesisPayload, now);
  const stopDist = stopDistancePct(h.exitPrice, h.activeStop);
  const rethesisDue = daysHeld != null && daysHeld > RETHESIS_DAYS;
  const reasons = ["thesis_intact"];
  if (rethesisDue) reasons.push("rethesis_due");
  if (skipped.length) reasons.push("winner_kept");
  const bits = holdSummaryBits(h, { daysHeld, stopDist, rethesisDue });
  return {
    symbol: h.symbol,
    quantity: h.quantity,
    action: "HOLD",
    reasons,
    reasonText: `HOLD ${h.symbol} (${h.quantity} sh): ${bits.join(" · ")}.`,
    limitPrice: h.referencePrice,
    nativeLimitPrice: h.nativeLimitPrice ?? h.referencePrice,
    ...sharedOrderFields(h),
    upsidePct: h.upside ?? null,
    ...(skipped.length ? { skippedExitReasons: skipped } : {}),
    ...(h.winner?.save ? { winnerSave: h.winner.save } : {}),
    stopDistancePct: stopDist,
    daysHeld: daysHeld != null ? Math.floor(daysHeld) : null,
  };
}

/**
 * Evaluate a held long position against stored Buydy signs and its recorded thesis.
 * Never invents prices or metrics; missing metrics do not trigger false panic sells.
 *
 * @param {{
 *   position: object,
 *   company?: object|null,
 *   thesis?: object|null,
 *   openOrders?: Array<object>,
 *   strategy?: object, strategy settings; `trailingExit: "enforce"` lets winners run (winnerRule.js)
 *   now?: Date,
 * }} input
 */
export function evaluateHoldingHealth(input = {}) {
  const position = input.position || {};
  const now = input.now instanceof Date ? input.now : new Date();
  const symbol = resolvePositionSymbol(position);
  const quantity = resolvePositionQuantity(position);
  if (!symbol || quantity <= 0) {
    return {
      symbol,
      quantity: 0,
      action: "NONE",
      reasons: [],
      reasonText: "",
      limitPrice: null,
    };
  }
  const working = classifyWorkingSellOrders(input.openOrders, symbol);
  if (working.inFlight.length > 0) {
    return {
      symbol,
      quantity,
      action: "HOLD",
      reasons: ["working_sell_exists"],
      reasonText: `${symbol}: working SELL order already open.`,
      limitPrice: null,
    };
  }

  // A broker stop or target already guards the position, so the code does not repeat them. The thesis checks
  // (DCF, cash, entry bar) still run; a break cancels the protection first, then sells.
  const brokerProtected = working.protective.length > 0;
  const holding = {
    ...readHolding(input, symbol, quantity, now),
    brokerProtected,
  };
  const { reasons, details, skipped } = collectExitSignals(holding);
  const protection = {
    brokerProtected,
    cancelOrderIds: working.protectiveIds,
    brokerStopOrder: working.stopOrder,
  };
  const readings = holdingReadings(holding, now);
  if (reasons.length > 0) {
    return { ...sellVerdict(holding, reasons, details), ...protection, readings };
  }
  return { ...holdVerdict(holding, now, skipped), ...protection, readings };
}
