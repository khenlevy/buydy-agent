import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import { explicitShareCap, resolveContractLotRules } from "./contractLots.js";
import {
  contractQuoteCurrency,
  contractUnitFactor,
  normalizeCurrencyPairMatch,
  scaleContractPrice,
} from "./currencyUnits.js";
import { isSingleLegVenue } from "./singleLegVenues.js";
import { resolveTickForPrice, roundToIbkrTick } from "./tickRounding.js";

function assertAccountCanTrade(rules, accountId, buydySymbol) {
  if (
    accountId &&
    Array.isArray(rules.canTradeAcctIds) &&
    rules.canTradeAcctIds.length > 0 &&
    !rules.canTradeAcctIds
      .map((id) => upperTrim(id))
      .includes(String(accountId).trim().toUpperCase())
  ) {
    throw ibkrError(
      `IBKR contract rules report account ${accountId} cannot trade ${buydySymbol}.`,
      "IBKR_CONTRACT_ACCOUNT_NOT_ELIGIBLE",
      403
    );
  }
}

/**
 * Share count follows the dollar tranche. A fixed 500-share clip spends a few hundred
 * dollars on a low-priced listing in any currency. Set maxSharesPerOrder only to opt into a cap.
 */
function alignQuantityToLots({ order, rules, side, maxSharesPerOrder, label }) {
  const { lotSize, minSize } = resolveContractLotRules(rules);
  const cap = explicitShareCap(maxSharesPerOrder);
  const maxPresetShares =
    side === "BUY" && cap != null ? Math.trunc(cap) : Number.POSITIVE_INFINITY;
  if (side === "BUY" && minSize > maxPresetShares) {
    throw ibkrError(
      `IBKR preset size guard skipped ${label} cleanly before /orders: exchange minimum board lot (${minSize} shares) exceeds IBKR Precautionary Size Limit (${maxPresetShares} shares).`,
      "IBKR_LOT_SIZE_EXCEEDS_BUDGET",
      400
    );
  }
  const requestedQty = Math.min(Math.trunc(Number(order.quantity) || 0), maxPresetShares);
  const alignedQty = Math.floor(requestedQty / lotSize) * lotSize;
  if (alignedQty < minSize || alignedQty < 1) {
    throw ibkrError(
      `IBKR board-lot guard blocked order on ${label}: risk-capped quantity (${requestedQty}) is below exchange minimum board lot (${minSize} shares).`,
      "IBKR_LOT_SIZE_EXCEEDS_BUDGET",
      400
    );
  }
  return alignedQty;
}

function assertOrderCurrencyMatchesContract(order, contractCurrency, hasNative, buydySymbol) {
  const foreignContractWithoutNative = contractCurrency && contractCurrency !== "USD" && !hasNative;
  if (
    foreignContractWithoutNative &&
    order.priceCurrency &&
    order.priceCurrency !== contractCurrency &&
    !normalizeCurrencyPairMatch(order.priceCurrency, contractCurrency)
  ) {
    throw ibkrError(
      `IBKR currency mismatch on ${buydySymbol}: order priceCurrency (${order.priceCurrency}) does not match contract currency (${contractCurrency}).`,
      "IBKR_CURRENCY_MISMATCH",
      400
    );
  }
  if (foreignContractWithoutNative && order.priceCurrency === "USD") {
    throw ibkrError(
      `IBKR currency guard blocked USD limit price on ${contractCurrency}-denominated contract ${buydySymbol}. Native currency price is required.`,
      "IBKR_NATIVE_PRICE_REQUIRED",
      400
    );
  }
}

/** Limit, stop, target and fair value in the contract's unit (native prices win when present). */
function resolveContractPrices(order, hasNative, quoteCurrency) {
  const unitFactor = hasNative
    ? contractUnitFactor(order.priceCurrency || order.currency, quoteCurrency)
    : 1;
  const nativeOr = (nativeValue, fallback) =>
    hasNative && nativeValue !== undefined ? nativeValue : fallback;
  return {
    baseLimit: scaleContractPrice(
      hasNative ? Number(order.nativeLimitPrice) : Number(order.limitPrice ?? order.price),
      unitFactor
    ),
    baseStop: scaleContractPrice(
      nativeOr(order.nativeStopLossPrice, order.stopLossPrice),
      unitFactor
    ),
    baseTarget: scaleContractPrice(
      nativeOr(order.nativeTakeProfitPrice, order.takeProfitPrice),
      unitFactor
    ),
    fairValue: scaleContractPrice(order.nativeFairValue, unitFactor),
  };
}

function roundPositiveOrNull(value, rules) {
  return value != null && Number(value) > 0 ? roundToIbkrTick(value, rules) : null;
}

/**
 * Keep exit legs on the correct side of the limit: a BUY stop sits below and its target above;
 * a SELL is mirrored. A leg on the wrong side moves one tick past the limit.
 */
function keepExitLegsOnCorrectSide({ side, limitPrice, stopLossPrice, takeProfitPrice, rules }) {
  const stepAtLimit = resolveTickForPrice(limitPrice, rules).increment || 0.01;
  const oneTickBelow = () =>
    roundToIbkrTick(Math.max(stepAtLimit, limitPrice - stepAtLimit), rules);
  const oneTickAbove = () => roundToIbkrTick(limitPrice + stepAtLimit, rules);
  let stop = stopLossPrice;
  let target = takeProfitPrice;
  if (stop != null && limitPrice != null) {
    if (side === "BUY" && stop >= limitPrice) stop = oneTickBelow();
    else if (side === "SELL" && stop <= limitPrice) stop = oneTickAbove();
  }
  if (target != null && limitPrice != null) {
    if (side === "BUY" && target <= limitPrice) target = oneTickAbove();
    else if (side === "SELL" && target >= limitPrice) target = oneTickBelow();
  }
  return { stopLossPrice: stop, takeProfitPrice: target };
}

/**
 * Aligns a risk-gated order to IBKR's contract-specific board lot (`sizeIncrement`),
 * minimum tick increment (`increment`), native trading currency, and venue order-type rules
 * (e.g. China Northbound Stock Connect `SEHKNTL` / `SEHKSZSE` permits single-leg DAY LMT only).
 *
 * @param {object} order
 * @param {object|null} contractInfo
 * @returns {{
 *   quantity: number,
 *   limitPrice: number,
 *   stopLossPrice: number|null,
 *   takeProfitPrice: number|null,
 *   singleLegOnly: boolean,
 *   currency: string|null,
 *   exchange: string|null,
 * }}
 */
export function alignOrderToContractRules(order = {}, contractInfo = null, options = {}) {
  const rules = contractInfo?.rules || {};
  const contractExchange = upperTrim(contractInfo?.exchange);
  const contractCurrency = upperTrim(contractInfo?.currency);
  const buydySymbol = upperTrim(order.buydySymbol || order.symbol);
  const suffix = buydySymbol.includes(".") ? buydySymbol.split(".").pop() : "";
  const side = String(order.side || "BUY").toUpperCase();

  assertAccountCanTrade(rules, options.accountId, buydySymbol);
  const alignedQty = alignQuantityToLots({
    order,
    rules,
    side,
    maxSharesPerOrder: options.maxSharesPerOrder,
    label: buydySymbol || contractInfo?.symbol || "contract",
  });

  const hasNative =
    Number.isFinite(Number(order.nativeLimitPrice)) && Number(order.nativeLimitPrice) > 0;
  assertOrderCurrencyMatchesContract(order, contractCurrency, hasNative, buydySymbol);

  const { baseLimit, baseStop, baseTarget, fairValue } = resolveContractPrices(
    order,
    hasNative,
    contractQuoteCurrency(contractInfo)
  );
  const limitPrice = roundToIbkrTick(baseLimit, rules);
  const { stopLossPrice, takeProfitPrice } = keepExitLegsOnCorrectSide({
    side,
    limitPrice,
    stopLossPrice: roundPositiveOrNull(baseStop, rules),
    takeProfitPrice: roundPositiveOrNull(baseTarget, rules),
    rules,
  });

  const singleLeg = isSingleLegVenue({
    contractCurrency,
    contractExchange,
    suffix,
  });

  return {
    quantity: alignedQty,
    limitPrice,
    stopLossPrice: singleLeg ? null : stopLossPrice,
    takeProfitPrice: singleLeg ? null : takeProfitPrice,
    fairValue: Number(fairValue) > 0 ? Number(fairValue) : null,
    singleLegOnly: singleLeg,
    currency: contractCurrency || order.priceCurrency || null,
    exchange: contractExchange || suffix || null,
  };
}
