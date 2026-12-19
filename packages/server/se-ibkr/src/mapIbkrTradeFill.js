import { IBKR_EXCHANGE_TO_BUYDY_SUFFIX } from "./config.js";
import { localAmountToUsd } from "./currencyUsd.js";

/**
 * Listing venue to the currency of the trade price. Unknown venues stay unmapped
 * so a local price is never stored as dollars.
 */
const LISTING_CURRENCY = Object.freeze({
  SMART: "USD",
  NASDAQ: "USD",
  NYSE: "USD",
  ARCA: "USD",
  AMEX: "USD",
  BATS: "USD",
  ISLAND: "USD",
  IEX: "USD",
  ASX: "AUD",
  SEHK: "HKD",
  SGX: "SGD",
  TSE: "CAD",
  VENTURE: "CAD",
  LSE: "GBP",
  LSEETF: "GBP",
});

/**
 * @param {string|null|undefined} exchange
 * @returns {string|null}
 */
export function listingExchangeCurrency(exchange) {
  const key = String(exchange || "")
    .trim()
    .toUpperCase();
  return LISTING_CURRENCY[key] || null;
}

/**
 * @param {string|null|undefined} side
 * @returns {"BUY"|"SELL"|null}
 */
function fillSide(side) {
  const raw = String(side || "")
    .trim()
    .toUpperCase();
  if (raw === "B" || raw === "BUY") return "BUY";
  if (raw === "S" || raw === "SELL") return "SELL";
  return null;
}

/**
 * One IBKR execution in the shape `computeVerifiedClosePnl` already reads.
 * Returns null when the symbol, side, size, or dollar price cannot be read.
 *
 * @param {object} trade
 * @param {{ conidToSymbol?: Map<number, string>, fxToUsdByCurrency?: Map<string, number> }} [opts]
 * @returns {object|null}
 */
export function mapIbkrTradeToFill(trade = {}, opts = {}) {
  const conid = Number(trade.conid);
  const conidToSymbol = opts.conidToSymbol;
  let buydySymbol = null;
  if (conidToSymbol && Number.isFinite(conid) && conidToSymbol.has(conid)) {
    buydySymbol = conidToSymbol.get(conid);
  }
  const ticker = String(trade.symbol || trade.ticker || "")
    .trim()
    .toUpperCase();
  const listing = String(trade.listing_exchange || trade.exchange || "")
    .trim()
    .toUpperCase();
  if (!buydySymbol && ticker) {
    const suffix = IBKR_EXCHANGE_TO_BUYDY_SUFFIX[listing];
    if (suffix) buydySymbol = `${ticker}.${suffix}`;
  }
  const side = fillSide(trade.side);
  const quantity = Number(trade.size ?? trade.qty);
  const localPrice = Number(trade.price);
  if (!buydySymbol || !side || !Number.isFinite(quantity) || quantity <= 0) return null;
  if (!Number.isFinite(localPrice) || localPrice <= 0) return null;

  const currency = listingExchangeCurrency(listing);
  if (!currency) return null;
  const fx = currency === "USD" ? 1 : opts.fxToUsdByCurrency?.get(currency);
  const limitPrice = localAmountToUsd(localPrice, currency, fx);
  if (limitPrice == null) return null;

  return {
    buydySymbol,
    side,
    quantity,
    limitPrice,
    status: "filled",
    currency,
    localPrice,
    conid: Number.isFinite(conid) ? conid : null,
  };
}
