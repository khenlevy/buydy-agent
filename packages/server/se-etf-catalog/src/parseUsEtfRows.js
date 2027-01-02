import { ETF_CATALOG_EODHD_TYPES, US_ETF_EXCHANGE_CODE } from "./constants.js";
import { etfMarketForExchange, etfRowFitsMarket } from "./etfMarkets.js";

/**
 * @param {string} code
 * @param {string} [listingExchange]
 */
export function buildUsEtfSymbol(code, listingExchange = US_ETF_EXCHANGE_CODE) {
  const ticker = String(code || "")
    .trim()
    .toUpperCase();
  if (!ticker) {
    throw new Error("ETF catalog row requires non-empty Code");
  }
  const suffix = String(listingExchange || US_ETF_EXCHANGE_CODE)
    .trim()
    .toUpperCase();
  return `${ticker}.${suffix}`;
}

/**
 * Normalize one embedded exchange_symbols row into catalog upsert payload.
 * @param {Record<string, unknown>} row
 * @param {string} [exchangeCode]
 */
export function parseUsEtfCatalogRow(row, exchangeCode = US_ETF_EXCHANGE_CODE) {
  const type = String(row?.Type || "")
    .trim()
    .toUpperCase();
  if (!ETF_CATALOG_EODHD_TYPES.includes(type) || !row?.Code) {
    return null;
  }
  const market = etfMarketForExchange(exchangeCode);
  if (market && !etfRowFitsMarket(market, row)) {
    return null;
  }
  const symbol = buildUsEtfSymbol(row.Code, exchangeCode);
  const ticker = String(row.Code).trim().toUpperCase();
  return {
    symbol,
    ticker,
    name: typeof row.Name === "string" ? row.Name.trim() : ticker,
    listingExchange: exchangeCode,
    exchange: typeof row.Exchange === "string" ? row.Exchange.trim().toUpperCase() : "",
    eodhdType: type,
    currency: typeof row.Currency === "string" ? row.Currency.trim().toUpperCase() : "",
    isin: typeof row.Isin === "string" ? row.Isin.trim().toUpperCase() : null,
    country: typeof row.Country === "string" ? row.Country.trim() : null,
  };
}

/**
 * @param {Array<Record<string, unknown>> | null | undefined} symbols
 * @param {string} [exchangeCode]
 */
export function parseUsEtfCatalogFromSymbols(symbols, exchangeCode = US_ETF_EXCHANGE_CODE) {
  if (!Array.isArray(symbols)) return [];
  const out = [];
  const seen = new Set();
  for (const row of symbols) {
    const parsed = parseUsEtfCatalogRow(row, exchangeCode);
    if (!parsed || seen.has(parsed.symbol)) continue;
    seen.add(parsed.symbol);
    out.push(parsed);
  }
  return out;
}

/**
 * Drop rows already listed on an earlier exchange of the same market (Toronto before
 * NEO), so a fund counts once in its peer groups. Same ticker is a cross-listing
 * unless both rows carry an ISIN and they differ. Adds the kept rows to `seen`.
 *
 * @param {ReturnType<typeof parseUsEtfCatalogRow>[]} rows
 * @param {Map<string, string | null>} seen ticker -> ISIN of rows kept so far
 * @returns {{ kept: NonNullable<ReturnType<typeof parseUsEtfCatalogRow>>[], dropped: string[] }}
 */
export function dropCrossListedEtfRows(rows, seen) {
  const kept = [];
  const dropped = [];
  for (const row of rows) {
    if (!row) continue;
    if (seen.has(row.ticker)) {
      const earlierIsin = seen.get(row.ticker);
      const differentFund = Boolean(earlierIsin && row.isin && earlierIsin !== row.isin);
      if (!differentFund) {
        dropped.push(row.symbol);
        continue;
      }
    }
    kept.push(row);
  }
  for (const row of kept) {
    if (!seen.has(row.ticker)) seen.set(row.ticker, row.isin || null);
  }
  return { kept, dropped };
}
