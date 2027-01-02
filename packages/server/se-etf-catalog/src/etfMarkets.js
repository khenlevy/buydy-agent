import {
  ETF_CA_LISTED_UNIVERSE,
  ETF_US_LISTED_UNIVERSE,
  US_ETF_EXCHANGE_CODE,
} from "./constants.js";

/**
 * ETF markets. Each market is its own peer group: its ETFs are ranked only
 * against each other, in their own currency, under label ids with its prefix.
 *
 * @typedef {{
 *   market: string,
 *   universe: string,
 *   exchangeCodes: readonly string[],
 *   currency: string,
 *   requireCurrency: boolean,
 *   excludedCodeSuffixes: readonly string[],
 *   labelPrefix: string,
 *   agentEligible: boolean,
 *   unsupportedMetricIds: readonly string[],
 * }} EtfMarket
 */

/**
 * Metrics left null for Canadian ETFs, because the inputs would make them imprecise
 * or EODHD has none:
 * - benchmarks are US series in USD, the ETFs trade in CAD (beta, alpha, tracking);
 * - EODHD labels no currency on total assets or average market cap;
 * - EODHD returns at most 10 holdings for them (VFV's only holding is VOO), so
 *   holdings-based figures would describe a partial or wrapper portfolio;
 * - EODHD sends no expense ratio for them (null on XEQT, VFV and ZSP; 17 non-zero
 *   values in 238 stored Canadian ETFs).
 * EODHD's own portfolio statistics (P/E, P/B, 3Y Sharpe) stay: EODHD reports them per
 * fund, in its currency, and they do not come from the holdings list.
 */
const CA_UNSUPPORTED_METRIC_IDS = Object.freeze([
  "SORTINO_RATIO",
  "BETA_TO_BENCHMARK",
  "JENSENS_ALPHA",
  "TRACKING_DIFFERENCE",
  "TRACKING_ERROR",
  "ASSETS_UNDER_MANAGEMENT",
  "TOP_TEN_HOLDINGS_CONCENTRATION",
  "EFFECTIVE_NUMBER_OF_HOLDINGS",
  "WEIGHTED_AVERAGE_MARKET_CAP",
  "NET_EXPENSE_RATIO",
  "provider:marketCap",
  "provider:etfAverageMktCap",
  "provider:etfHoldingsCount",
  "provider:etfTop10Weight",
  "provider:etfLargestHoldingWeight",
  "provider:etfExpenseRatio",
]);

/** @type {Readonly<Record<string, EtfMarket>>} */
export const ETF_MARKETS = Object.freeze({
  US: Object.freeze({
    market: "US",
    universe: ETF_US_LISTED_UNIVERSE,
    exchangeCodes: Object.freeze([US_ETF_EXCHANGE_CODE]),
    currency: "USD",
    requireCurrency: false,
    excludedCodeSuffixes: Object.freeze([]),
    labelPrefix: "",
    agentEligible: true,
    unsupportedMetricIds: Object.freeze([]),
  }),
  CA: Object.freeze({
    market: "CA",
    universe: ETF_CA_LISTED_UNIVERSE,
    exchangeCodes: Object.freeze(["TO", "NEO"]),
    currency: "CAD",
    // Toronto also lists USD units of the same funds ("-U"); they would mix currencies.
    requireCurrency: true,
    excludedCodeSuffixes: Object.freeze(["-U"]),
    labelPrefix: "ca:",
    // The trading agent trades USD ETFs only.
    agentEligible: false,
    unsupportedMetricIds: CA_UNSUPPORTED_METRIC_IDS,
  }),
});

export const ETF_MARKET_LIST = Object.freeze(Object.values(ETF_MARKETS));

/** Every ETF universe tag, for queries that span markets. */
export const ETF_LISTED_UNIVERSES = Object.freeze(ETF_MARKET_LIST.map((m) => m.universe));

/** Every exchange code the ETF catalog syncs. */
export const ETF_CATALOG_EXCHANGE_CODES = Object.freeze(
  ETF_MARKET_LIST.flatMap((m) => m.exchangeCodes)
);

/**
 * @param {string | null | undefined} exchangeCode e.g. "US", "TO", "NEO"
 * @returns {EtfMarket | null}
 */
export function etfMarketForExchange(exchangeCode) {
  const code = String(exchangeCode || "")
    .trim()
    .toUpperCase();
  return ETF_MARKET_LIST.find((m) => m.exchangeCodes.includes(code)) || null;
}

/**
 * @param {string | null | undefined} symbol e.g. "VOO.US", "XEQT.TO"
 * @returns {EtfMarket | null}
 */
export function etfMarketForSymbol(symbol) {
  const text = String(symbol || "");
  const dot = text.lastIndexOf(".");
  if (dot <= 0) return null;
  return etfMarketForExchange(text.slice(dot + 1));
}

/**
 * @param {string | null | undefined} labelId stored label id, e.g. "bonds" or "ca:bonds"
 * @returns {EtfMarket}
 */
export function etfMarketForLabelId(labelId) {
  const text = String(labelId || "");
  return (
    ETF_MARKET_LIST.find((m) => m.labelPrefix && text.startsWith(m.labelPrefix)) || ETF_MARKETS.US
  );
}

/**
 * Stored label ids for a market: taxonomy ids with the market's prefix.
 *
 * @param {EtfMarket} market
 * @param {string[]} labelIds
 */
export function toMarketLabelIds(market, labelIds) {
  if (!market?.labelPrefix) return [...labelIds];
  return labelIds.map((id) => `${market.labelPrefix}${id}`);
}

/**
 * Taxonomy label id from a stored one ("ca:bonds" -> "bonds").
 *
 * @param {string} labelId
 */
export function toTaxonomyLabelId(labelId) {
  const market = etfMarketForLabelId(labelId);
  return market.labelPrefix ? String(labelId).slice(market.labelPrefix.length) : String(labelId);
}

/**
 * True when an exchange_symbols row belongs in the market's catalog.
 *
 * @param {EtfMarket} market
 * @param {{ Code?: unknown, Currency?: unknown }} row
 */
export function etfRowFitsMarket(market, row) {
  const code = String(row?.Code || "")
    .trim()
    .toUpperCase();
  if (market.excludedCodeSuffixes.some((suffix) => code.endsWith(suffix))) return false;
  if (!market.requireCurrency) return true;
  const currency = String(row?.Currency || "")
    .trim()
    .toUpperCase();
  return currency === market.currency;
}

/**
 * False for ETFs of a market the trading agent does not trade (Canada). Symbols of
 * no known market keep their old behavior, so the agent's US list is unchanged.
 *
 * @param {string} symbol
 */
export function isAgentEligibleEtfSymbol(symbol) {
  const market = etfMarketForSymbol(symbol);
  return market ? market.agentEligible : true;
}

/**
 * The `market` query parameter: "CA" picks Canada, anything else is US.
 *
 * @param {unknown} value
 * @returns {EtfMarket}
 */
export function parseEtfMarketParam(value) {
  const key = String(value || "")
    .trim()
    .toUpperCase();
  return ETF_MARKETS[key] || ETF_MARKETS.US;
}

/**
 * Mongo filter for one market's `etf_catalog` rows. US also keeps rows with no
 * listingExchange, which predate the field.
 *
 * @param {EtfMarket} market
 */
export function etfCatalogMarketFilter(market) {
  if (market.market === ETF_MARKETS.US.market) {
    const otherCodes = ETF_MARKET_LIST.filter((m) => m !== market).flatMap((m) => m.exchangeCodes);
    return { listingExchange: { $nin: otherCodes } };
  }
  return { listingExchange: { $in: [...market.exchangeCodes] } };
}

/**
 * A fundamentals doc with its stored label ids turned back into taxonomy ids,
 * so label filters and display names work the same in every market.
 *
 * @template {{ computedLabels?: string[] }} T
 * @param {T} doc
 * @returns {T}
 */
export function withTaxonomyLabels(doc) {
  if (!Array.isArray(doc?.computedLabels)) return doc;
  return { ...doc, computedLabels: doc.computedLabels.map(toTaxonomyLabelId) };
}
