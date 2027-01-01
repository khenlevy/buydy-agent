import { sectorIsCapped } from "@buydy/se-agent-gateway";
import { knownSector } from "./concentration.js";

/**
 * What decides whether a name can be bought at all, whatever its quality.
 *
 * @typedef {{
 *   sectorHoldings?: Array<{ symbol?: string, sector?: string, marketValueUsd?: number }>,
 *   equityUsd?: number|null,
 *   canTradeSymbol?: (symbol: string) => boolean,
 * }} BuyBook `canTradeSymbol` is false for an exchange the broker does not carry
 */

/**
 * Why the buy check would refuse this name today, or null. A row that names no sector is not
 * blocked, and neither is any sector while the held sectors are unknown.
 *
 * @param {{ symbol?: string, sector?: string|null, type?: string }} row
 * @param {BuyBook|null} [book]
 * @returns {"exchange_not_tradable"|"sector_unknown"|"sector_full"|null}
 */
export function unbuyableReason(row, book = null) {
  if (!row?.symbol) return null;
  if (typeof book?.canTradeSymbol === "function" && !book.canTradeSymbol(row.symbol)) {
    return "exchange_not_tradable";
  }
  const sector = String(row.sector || "").trim();
  if (!sector || row.type === "etf") return null;
  if (!knownSector(sector)) return "sector_unknown";
  if (!book?.sectorHoldings?.length) return null;
  return sectorIsCapped(book.sectorHoldings, sector, book.equityUsd) ? "sector_full" : null;
}

/**
 * @param {Array<{ symbol?: string, sector?: string|null }>} rows screen triage rows or index docs
 * @param {BuyBook|null} [book]
 * @returns {Set<string>} the names research should skip
 */
export function unbuyableSymbols(rows, book = null) {
  const blocked = (Array.isArray(rows) ? rows : []).filter((row) => unbuyableReason(row, book));
  return new Set(blocked.map((row) => String(row.symbol).toUpperCase()));
}
