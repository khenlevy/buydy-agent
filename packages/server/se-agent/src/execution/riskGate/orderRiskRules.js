import {
  resolvePositionQuantity,
  resolvePositionSymbol,
} from "../../decisions/portfolio/positionReadings.js";

/**
 * Each rule reads the normalized order context and returns a reason code,
 * an array of codes, or null. Rules run in the order listed in ORDER_RISK_RULES,
 * which is the order reasons are reported.
 */

function optionalNumber(value) {
  return value !== undefined && value !== null ? Number(value) : null;
}

function upperSet(values) {
  return new Set(values.map((value) => String(value).toUpperCase()));
}

function nonEmptyList(value) {
  return Array.isArray(value) && value.length > 0;
}

function positiveFinite(n) {
  return Number.isFinite(n) && n > 0;
}

/**
 * @param {Object} order
 * @param {Object} limits merged limits
 */
export function readOrder(order, limits) {
  const quantity = Number(order.quantity);
  const limitPrice = Number(order.limitPrice ?? order.price);
  return {
    order,
    limits,
    side: String(order.side || "").toUpperCase(),
    orderType: String(order.orderType || order.type || "").toUpperCase(),
    quantity,
    limitPrice,
    stopLossPrice: optionalNumber(order.stopLossPrice),
    referencePrice: optionalNumber(order.referencePrice),
    symbol: String(order.buydySymbol || order.symbol || "")
      .trim()
      .toUpperCase(),
    notionalUsd:
      Number.isFinite(quantity) && Number.isFinite(limitPrice) && quantity > 0 && limitPrice > 0
        ? quantity * limitPrice
        : null,
  };
}

const symbolRequired = (o) => (o.symbol ? null : "symbol_required");

const sideAllowed = (o) => (o.limits.allowedSides.includes(o.side) ? null : "side_not_allowed");

const limitOrdersOnly = (o) =>
  o.limits.allowedOrderTypes.includes(o.orderType) ? null : "limit_orders_only";

const quantityValid = (o) =>
  Number.isFinite(o.quantity) && o.quantity > 0 ? null : "quantity_invalid";

const limitPriceRequired = (o) =>
  o.orderType === "LMT" && !positiveFinite(o.limitPrice) ? "limit_price_required" : null;

const maxNotional = (o) =>
  o.side === "BUY" && o.notionalUsd !== null && o.notionalUsd > o.limits.maxNotionalUsd
    ? "max_notional_exceeded"
    : null;

const buysHalted = (o) => (o.limits.haltActive && o.side === "BUY" ? "new_buys_halted" : null);

function exchangeSessionOpen(o) {
  const session = o.exchangeSession;
  if (!o.limits.requireSessionOpen || !session) return null;
  if (!session.known) return "exchange_session_unknown";
  if (session.isOpen === false) return "exchange_session_closed";
  return null;
}

/** BUY notional with known equity, the only case the equity-based caps apply. */
function sizedBuy(o) {
  return (
    o.side === "BUY" &&
    o.notionalUsd !== null &&
    Number.isFinite(o.limits.accountEquityUsd) &&
    o.limits.accountEquityUsd > 0
  );
}

function reservedCash(o) {
  const { limits } = o;
  if (!sizedBuy(o) || !positiveFinite(limits.reservedCashPct)) return null;
  const deployedUsd = (Number(limits.deployedUsd) || 0) + (Number(limits.workingBuyUsd) || 0);
  const maxDeployedUsd =
    Math.round(limits.accountEquityUsd * (100 - Number(limits.reservedCashPct))) / 100;
  return deployedUsd + o.notionalUsd > maxDeployedUsd + 1e-6 ? "reserved_cash_exceeded" : null;
}

function maxOpenPositions(o) {
  const { limits } = o;
  if (o.side !== "BUY" || !(limits.maxOpenPositions > 0)) return null;
  const open = (Number(limits.positionCount) || 0) + (Number(limits.workingBuyCount) || 0);
  return open >= limits.maxOpenPositions ? "max_open_positions_exceeded" : null;
}

function maxPositionWeight(o) {
  if (!sizedBuy(o) || !Number.isFinite(o.limits.maxPositionWeightPct)) return null;
  const weightPct = (o.notionalUsd / o.limits.accountEquityUsd) * 100;
  return weightPct > o.limits.maxPositionWeightPct ? "max_position_weight_exceeded" : null;
}

function sellHeldQuantity(o) {
  if (o.side !== "SELL" || !Array.isArray(o.limits.positions)) return null;
  const held = o.limits.positions.find((pos) => resolvePositionSymbol(pos) === o.symbol);
  const heldQty = resolvePositionQuantity(held);
  if (!held || heldQty <= 0) return "position_not_held";
  if (Number.isFinite(o.quantity) && o.quantity > heldQty) return "sell_exceeds_position";
  return null;
}

function workingSell(o) {
  if (o.side !== "SELL" || !Array.isArray(o.limits.openOrders)) return null;
  const dupSell = o.limits.openOrders.some(
    (ord) =>
      String(ord?.side || "").toUpperCase() === "SELL" && resolvePositionSymbol(ord) === o.symbol
  );
  return dupSell ? "working_sell_exists" : null;
}

function slippageCollar(o) {
  if (
    !positiveFinite(o.referencePrice) ||
    !positiveFinite(o.limitPrice) ||
    !Number.isFinite(o.limits.maxLimitPriceSlippagePct)
  ) {
    return null;
  }
  const maxFactor = o.limits.maxLimitPriceSlippagePct / 100;
  if (o.side === "BUY" && o.limitPrice > o.referencePrice * (1 + maxFactor)) {
    return "limit_price_above_slippage_collar";
  }
  if (o.side === "SELL" && o.limitPrice < o.referencePrice * (1 - maxFactor)) {
    return "limit_price_below_slippage_collar";
  }
  return null;
}

const stopLossRequired = (o) =>
  o.side === "BUY" && o.limits.requireStopLoss && !positiveFinite(o.stopLossPrice)
    ? "stop_loss_required"
    : null;

function stopLossDirection(o) {
  if (o.stopLossPrice === null) return null;
  if (!positiveFinite(o.stopLossPrice)) return "stop_loss_invalid";
  if (!positiveFinite(o.limitPrice)) return null;
  if (o.side === "BUY" && o.stopLossPrice >= o.limitPrice) {
    return "stop_loss_must_be_below_buy_limit";
  }
  if (o.side === "SELL" && o.stopLossPrice <= o.limitPrice) {
    return "stop_loss_must_be_above_sell_limit";
  }
  return null;
}

const thesisRequired = (o) =>
  o.limits.requireThesis && (!o.order.thesis || !String(o.order.thesis).trim())
    ? "thesis_required"
    : null;

function symbolAllowlist(o) {
  if (!nonEmptyList(o.limits.allowedSymbols)) return null;
  return o.symbol && !upperSet(o.limits.allowedSymbols).has(o.symbol)
    ? "symbol_not_in_allowlist"
    : null;
}

function symbolBlocklist(o) {
  if (!nonEmptyList(o.limits.blockedSymbols)) return null;
  return o.symbol && upperSet(o.limits.blockedSymbols).has(o.symbol) ? "symbol_blocked" : null;
}

/** An empty symbol has no exchange and is never allowed. */
function exchangeAllowlist(o) {
  if (!nonEmptyList(o.limits.allowedExchanges)) return null;
  const exchange = o.symbol.includes(".") ? o.symbol.split(".").pop() : "";
  return upperSet(o.limits.allowedExchanges).has(exchange) ? null : "exchange_not_allowed";
}

export const ORDER_RISK_RULES = Object.freeze([
  symbolRequired,
  sideAllowed,
  limitOrdersOnly,
  quantityValid,
  limitPriceRequired,
  maxNotional,
  buysHalted,
  exchangeSessionOpen,
  reservedCash,
  maxOpenPositions,
  maxPositionWeight,
  sellHeldQuantity,
  workingSell,
  slippageCollar,
  stopLossRequired,
  stopLossDirection,
  thesisRequired,
  symbolAllowlist,
  symbolBlocklist,
  exchangeAllowlist,
]);
