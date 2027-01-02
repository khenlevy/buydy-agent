import { IBKR_EXCHANGE_TO_BUYDY_SUFFIX } from "./config.js";
import { localAmountToUsd } from "./currencyUsd.js";

/**
 * Listing venue to the currency of the trade price, for venues whose quote currency is beyond
 * doubt. IBKR's own contract currency (`currencyByConid`, from the positions it reported) wins
 * over this table; a venue in neither stays unmapped, so a local price is never stored as
 * dollars. Johannesburg and Tel Aviv are left out on purpose: their quote unit differs by
 * listing, so only the contract's own currency may price them.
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
  TSE: "CAD",
  VENTURE: "CAD",
  LSE: "GBP",
  LSEETF: "GBP",
  ISE: "EUR",
  SBF: "EUR",
  AEB: "EUR",
  EBR: "EUR",
  "ENEXT.BE": "EUR",
  IBIS: "EUR",
  IBIS2: "EUR",
  XETRA: "EUR",
  FWB: "EUR",
  BVME: "EUR",
  BM: "EUR",
  VSE: "EUR",
  BVL: "EUR",
  HEX: "EUR",
  OMXH: "EUR",
  EBS: "CHF",
  SWX: "CHF",
  SFB: "SEK",
  OMXS: "SEK",
  CPH: "DKK",
  OMXC: "DKK",
  OSE: "NOK",
  ASX: "AUD",
  SEHK: "HKD",
  SEHKNTL: "CNH",
  SEHKSZSE: "CNH",
  SGX: "SGD",
  TSEJ: "JPY",
  KRX: "KRW",
  KSE: "KRW",
  KOSDAQ: "KRW",
  TWSE: "TWD",
  TPEX: "TWD",
  NSE: "INR",
  MEXI: "MXN",
  BOVESPA: "BRL",
  B3: "BRL",
  BVMF: "BRL",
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
 * The currency of a trade's price: the execution's own field when IBKR sends one, then the
 * contract's currency as IBKR reported it on a position, then the venue table.
 *
 * @param {object} trade
 * @param {string} listing upper-cased listing venue
 * @param {number} conid
 * @param {Map<number, string>|undefined} currencyByConid
 * @returns {string|null}
 */
function fillCurrency(trade, listing, conid, currencyByConid) {
  const own = String(trade.currency || "")
    .trim()
    .toUpperCase();
  if (own) return own;
  const reported = Number.isFinite(conid) ? currencyByConid?.get(conid) : null;
  if (reported) return String(reported).trim().toUpperCase();
  return listingExchangeCurrency(listing);
}

/**
 * One IBKR execution in the shape `verifiedClose` reads.
 * Returns null when the symbol, side, size, currency or dollar price cannot be read.
 *
 * @param {object} trade
 * @param {{ conidToSymbol?: Map<number, string>, fxToUsdByCurrency?: Map<string, number>, currencyByConid?: Map<number, string> }} [opts]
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

  const currency = fillCurrency(trade, listing, conid, opts.currencyByConid);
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
