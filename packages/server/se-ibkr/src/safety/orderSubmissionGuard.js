import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import {
  IBKR_DEFAULT_MAX_ORDERS_PER_HOUR,
  IBKR_DEFAULT_ORDER_SYMBOL_COOLDOWN_MS,
} from "./constants.js";

const ONE_HOUR_MS = 3_600_000;

/**
 * Sanitizes clientOrderId (`cOID`) for IBKR Client Portal Web API (alphanumeric, `-`, `_`, <= 40 chars).
 */
export function sanitizeIbkrClientOrderId(rawId, conid, nowMs = Date.now()) {
  const fallback = `buydy_${Number(conid) || 0}_${nowMs.toString(36)}`;
  const cleaned = String(rawId || fallback)
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "_")
    .slice(0, 40);
  return cleaned || fallback;
}

/**
 * Throws unless `quantity` is a whole number >= 1 (IBKR Client Portal blocks fractional orders).
 *
 * @param {unknown} rawQuantity
 * @param {string} [suffix] appended to the message
 * @returns {number} the numeric quantity
 */
export function assertWholeShareQuantity(rawQuantity, suffix = "") {
  const quantity = Number(rawQuantity);
  if (!Number.isFinite(quantity) || quantity < 1 || !Number.isInteger(quantity)) {
    throw ibkrError(
      `IBKR Client Portal Gateway requires whole-share integer quantity >= 1 (received ${rawQuantity}).${suffix}`,
      "IBKR_FRACTIONAL_QUANTITY_BLOCKED",
      400
    );
  }
  return quantity;
}

/** Duplicate-order key: conid (or symbol) + side. */
function orderDedupeParts(order, conid) {
  return {
    side: upperTrim(order.side),
    symKey: upperTrim(conid || order.buydySymbol || order.symbol),
  };
}

/**
 * Enforces whole-share quantities (IBKR Client Portal Gateway blocks fractional orders
 * as of Oct 30, 2026), duplicate symbol+side cooldowns, and hourly order caps (OER protection).
 *
 * @param {{
 *   symbolCooldownMs?: number,
 *   maxOrdersPerHour?: number,
 *   nowFn?: () => number,
 * }} [options]
 */
export function createIbkrOrderSubmissionGuard(options = {}) {
  const symbolCooldownMs =
    options.symbolCooldownMs !== undefined
      ? Math.max(0, Number(options.symbolCooldownMs) || 0)
      : IBKR_DEFAULT_ORDER_SYMBOL_COOLDOWN_MS;
  const maxOrdersPerHour =
    Number(options.maxOrdersPerHour) > 0
      ? Number(options.maxOrdersPerHour)
      : IBKR_DEFAULT_MAX_ORDERS_PER_HOUR;
  const nowFn = options.nowFn || (() => Date.now());

  /** @type {Map<string, number>} */
  const lastOrderByKey = new Map();
  /** @type {number[]} */
  const orderTimestamps = [];

  function validateOrderShape(order = {}) {
    assertWholeShareQuantity(order.quantity, " Fractional orders are blocked.");
    const price = Number(order.limitPrice ?? order.price);
    if (!Number.isFinite(price) || price <= 0) {
      throw ibkrError(
        `IBKR LMT order requires positive limitPrice (received ${price}).`,
        "IBKR_INVALID_LIMIT_PRICE",
        400
      );
    }
    const orderType = upperTrim(order.orderType || "LMT");
    if (orderType !== "LMT") {
      throw ibkrError(
        `IBKR safety guard permits LMT parent orders only (received ${orderType}).`,
        "IBKR_UNSUPPORTED_ORDER_TYPE",
        400
      );
    }
  }

  function assertUnderHourlyCap(now) {
    while (orderTimestamps.length > 0 && now - orderTimestamps[0] >= ONE_HOUR_MS) {
      orderTimestamps.shift();
    }
    if (orderTimestamps.length >= maxOrdersPerHour) {
      throw ibkrError(
        `IBKR Order Efficiency Ratio (OER) guard blocked order: hourly cap (${maxOrdersPerHour} orders/hr) reached.`,
        "IBKR_HOURLY_ORDER_CAP_EXCEEDED",
        429
      );
    }
  }

  function assertSymbolCooldownElapsed(order, conid, now) {
    const { side, symKey } = orderDedupeParts(order, conid);
    const prevAt = lastOrderByKey.get(`${symKey}:${side}`) || 0;
    if (symbolCooldownMs > 0 && prevAt > 0 && now - prevAt < symbolCooldownMs) {
      const waitSec = Math.ceil((symbolCooldownMs - (now - prevAt)) / 1000);
      throw ibkrError(
        `IBKR duplicate-order guard blocked repeat ${side} on ${symKey} (${waitSec}s cooldown remaining — never force-retry orders).`,
        "IBKR_DUPLICATE_ORDER_COOLDOWN",
        409
      );
    }
  }

  function assertCanSubmitOrder(order = {}, conid = null) {
    validateOrderShape(order);
    const now = nowFn();
    assertUnderHourlyCap(now);
    assertSymbolCooldownElapsed(order, conid, now);
  }

  function recordOrderAttempt(order = {}, conid = null) {
    const now = nowFn();
    const { side, symKey } = orderDedupeParts(order, conid);
    lastOrderByKey.set(`${symKey}:${side}`, now);
    orderTimestamps.push(now);
  }

  return {
    validateOrderShape,
    assertUnderHourlyCap: () => assertUnderHourlyCap(nowFn()),
    assertCanSubmitOrder,
    recordOrderAttempt,
  };
}
