import {
  computePortfolioBudget,
  resolvePositionQuantity,
  resolvePositionSymbol,
} from "../../decisions/portfolioManager.js";
import { evaluateOrderRisk } from "../../execution/riskGate.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";

const DEFAULT_STOP_LOSS_PCT = 7;
const DEFAULT_TAKE_PROFIT_PCT = 15;
const DEFAULT_TRANCHE_PCT = 5;
const DEFAULT_MAX_POSITION_WEIGHT_PCT = 20;
const FALLBACK_EQUITY_USD = 100_000;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** `Number(value)` when it is finite and above zero, otherwise `fallback`. */
function positiveOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** A caller-supplied bracket price, rounded to cents. A missing, zero or non-numeric value is `null`. */
function explicitPrice(value) {
  return value && Number.isFinite(Number(value)) ? round2(Number(value)) : null;
}

function referencePriceFor(input, limitPrice) {
  return input.referencePrice ? Number(input.referencePrice) : round2(limitPrice);
}

function weightPct(notionalUsd, accountEquityUsd) {
  return accountEquityUsd > 0 ? round2((notionalUsd / accountEquityUsd) * 100) : null;
}

/** The model may tighten, never loosen, the per-position weight ceiling. */
function limitsWithRequestedWeight(input, riskLimits) {
  const requested = Number(input.maxPositionWeightPct);
  if (!(Number.isFinite(requested) && requested > 0)) return { ...riskLimits };
  return {
    ...riskLimits,
    maxPositionWeightPct: Math.min(
      requested,
      Number(riskLimits.maxPositionWeightPct) || DEFAULT_MAX_POSITION_WEIGHT_PCT
    ),
  };
}

function riskGateCheckFor(orderCandidate, book) {
  const { riskLimits, accountEquityUsd, budget, positions, openOrders } = book;
  return evaluateOrderRisk(orderCandidate, {
    ...riskLimits,
    accountEquityUsd,
    deployedUsd: budget.deployedUsd,
    workingBuyUsd: budget.workingBuyUsd,
    positionCount: budget.positionCount,
    workingBuyCount: budget.workingBuyCount,
    positions,
    openOrders,
  });
}

function sellQuantity(heldQty, trimPctInput) {
  if (heldQty <= 0) return 0;
  const trimPct = Number(trimPctInput);
  if (Number.isFinite(trimPct) && trimPct > 0 && trimPct < 100) {
    return Math.min(heldQty, Math.max(1, Math.floor((heldQty * trimPct) / 100)));
  }
  return heldQty;
}

function sizeSell(order, book) {
  const { input, symbol, limitPrice, existingPosition } = order;
  const heldQty = existingPosition ? resolvePositionQuantity(existingPosition) : 0;
  const recommendedQuantity = sellQuantity(heldQty, input.trimPct);
  const notionalUsd = round2(recommendedQuantity * limitPrice);
  const orderCandidate = {
    buydySymbol: symbol,
    side: "SELL",
    orderType: "LMT",
    quantity: recommendedQuantity,
    limitPrice: round2(limitPrice),
    stopLossPrice: explicitPrice(input.stopLossPrice),
    takeProfitPrice: explicitPrice(input.takeProfitPrice),
    referencePrice: referencePriceFor(input, limitPrice),
    thesis: input.thesis || `Exit ${symbol} (${recommendedQuantity} sh)`,
  };
  return {
    orderCandidate,
    sizing: {
      recommendedQuantity,
      limitPrice: round2(limitPrice),
      stopLossPrice: orderCandidate.stopLossPrice,
      takeProfitPrice: orderCandidate.takeProfitPrice,
      notionalUsd,
      maxLossUsd: 0,
      expectedGainUsd: null,
      rewardToRiskRatio: null,
      portfolioWeightPct: weightPct(notionalUsd, book.accountEquityUsd),
      upsideToFairValuePct: null,
    },
  };
}

function bracketPrices(input, limitPrice, fairValue) {
  const stopLossPct = positiveOr(input.stopLossPct, DEFAULT_STOP_LOSS_PCT);
  const takeProfitPct = positiveOr(input.takeProfitPct, DEFAULT_TAKE_PROFIT_PCT);
  const stopLossPrice =
    explicitPrice(input.stopLossPrice) ?? round2(limitPrice * (1 - stopLossPct / 100));
  const explicitTarget = explicitPrice(input.takeProfitPrice);
  const takeProfitPrice =
    explicitTarget ??
    (fairValue && Number.isFinite(fairValue) && fairValue > limitPrice
      ? round2(fairValue)
      : round2(limitPrice * (1 + takeProfitPct / 100)));
  return { stopLossPrice, takeProfitPrice };
}

function buyQuantity({ input, limitPrice, perShareRisk }, { budget, accountEquityUsd }) {
  const tranchePct = positiveOr(
    input.tranchePct,
    positiveOr(budget.tranchePct, DEFAULT_TRANCHE_PCT)
  );
  const maxRiskPctOfEquity = positiveOr(input.maxRiskPctOfEquity, tranchePct);
  const effectiveCeiling = !budget.canOpenNewPosition
    ? 0
    : Math.min(budget.hardTradeCeilingUsd, Math.max(budget.nextTradeCapUsd, limitPrice));
  const maxDollarRiskUsd = accountEquityUsd * (maxRiskPctOfEquity / 100);
  const sharesByRisk = perShareRisk > 0 ? Math.floor(maxDollarRiskUsd / perShareRisk) : Infinity;
  const sharesByNotional =
    effectiveCeiling >= limitPrice ? Math.floor(effectiveCeiling / limitPrice) : 0;
  return sharesByNotional >= 1 ? Math.max(1, Math.min(sharesByRisk, sharesByNotional)) : 0;
}

function sizeBuy(order, book) {
  const { input, symbol, side, limitPrice, fairValue } = order;
  const { stopLossPrice, takeProfitPrice } = bracketPrices(input, limitPrice, fairValue);
  const perShareRisk = Math.abs(limitPrice - stopLossPrice);
  const perShareReward = Math.abs(takeProfitPrice - limitPrice);
  const recommendedQuantity = buyQuantity({ input, limitPrice, perShareRisk }, book);
  const notionalUsd = round2(recommendedQuantity * limitPrice);
  const orderCandidate = {
    buydySymbol: symbol,
    side,
    orderType: "LMT",
    quantity: recommendedQuantity,
    limitPrice: round2(limitPrice),
    stopLossPrice,
    takeProfitPrice,
    referencePrice: referencePriceFor(input, limitPrice),
    thesis: input.thesis || "Sized via deterministic risk/reward model",
  };
  return {
    orderCandidate,
    sizing: {
      recommendedQuantity,
      limitPrice: round2(limitPrice),
      stopLossPrice,
      takeProfitPrice,
      notionalUsd,
      maxLossUsd: round2(recommendedQuantity * perShareRisk),
      expectedGainUsd: round2(recommendedQuantity * perShareReward),
      rewardToRiskRatio: perShareRisk > 0 ? round2(perShareReward / perShareRisk) : null,
      portfolioWeightPct: weightPct(notionalUsd, book.accountEquityUsd),
      upsideToFairValuePct:
        fairValue && limitPrice > 0 ? round2(((fairValue - limitPrice) / limitPrice) * 100) : null,
    },
  };
}

function parseSizingOrder(input, positions) {
  const symbol = String(input.buydySymbol || "")
    .trim()
    .toUpperCase();
  const side = String(input.side || "BUY")
    .trim()
    .toUpperCase();
  const limitPrice = Number(input.limitPrice);
  const fairValue =
    input.fairValue !== undefined && input.fairValue !== null ? Number(input.fairValue) : null;
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
    throw new Error("Positive numeric limitPrice is required");
  }
  const existingPosition = Array.isArray(positions)
    ? positions.find((p) => resolvePositionSymbol(p) === symbol) || null
    : null;
  return { input, symbol, side, limitPrice, fairValue, existingPosition };
}

/**
 * Deterministic quantitative position sizing & risk/reward calculator.
 * Ensures the LLM never has to guess share counts or do floating-point division in its head.
 *
 * @param {Object} input
 * @param {Object} account
 * @param {Array<Object>} positions
 * @param {Object} [riskLimits]
 * @param {Array<Object>} [openOrders]
 */
export function computeDeterministicTradeSizing(
  input = {},
  account = {},
  positions = [],
  riskLimits = {},
  openOrders = []
) {
  const order = parseSizingOrder(input, positions);
  const budget = computePortfolioBudget({
    account,
    positions,
    openOrders,
    riskLimits: limitsWithRequestedWeight(input, riskLimits),
    fallbackEquityUsd: FALLBACK_EQUITY_USD,
  });
  const book = {
    riskLimits,
    budget,
    accountEquityUsd: budget.equityUsd || FALLBACK_EQUITY_USD,
    positions,
    openOrders,
  };
  const { orderCandidate, sizing } =
    order.side === "SELL" ? sizeSell(order, book) : sizeBuy(order, book);
  return {
    buydySymbol: order.symbol,
    side: order.side,
    existingPosition: order.existingPosition,
    budget,
    sizing,
    exchangeSession: symbolExchangeSession(order.symbol),
    riskGateCheck: riskGateCheckFor(orderCandidate, book),
    readyOrderPayload: orderCandidate,
  };
}
