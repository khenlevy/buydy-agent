import { ETF_CATALOG_EODHD_TYPES } from "./constants.js";
import { loadEtfCatalogSymbols } from "./syncCatalogFromExchangeSymbols.js";

/**
 * @param {unknown} type EODHD exchange_symbols Type field
 */
export function isEodhdEtfType(type) {
  const normalized = String(type || "")
    .trim()
    .toUpperCase();
  return ETF_CATALOG_EODHD_TYPES.includes(normalized);
}

/**
 * Active ETF symbols from etf_catalog (uppercase keys).
 * @param {import('mongoose').Model} EtfCatalog
 */
export async function loadActiveEtfSymbolSet(EtfCatalog) {
  const symbols = await loadEtfCatalogSymbols(EtfCatalog);
  return new Set(symbols.map((s) => s.toUpperCase()));
}

/**
 * @param {{ Type?: string, Code?: string }} symbolRow
 * @param {Set<string>} [etfCatalogSymbols]
 * @param {string} [fullSymbol] e.g. SPY.US
 */
export function shouldSkipStockSymbol(symbolRow, etfCatalogSymbols, fullSymbol) {
  if (isEodhdEtfType(symbolRow?.Type)) return true;
  if (!etfCatalogSymbols?.size || !fullSymbol) return false;
  return etfCatalogSymbols.has(fullSymbol.toUpperCase());
}
