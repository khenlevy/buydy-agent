/**
 * ETF compare search ranking. Pure: the API loads catalog rows and AUM.
 *
 * Order: exact ticker, ticker prefix, name word start, name contains.
 * Inside a tier the larger fund (AUM) comes first, so "VO" shows VOO before VOOG.
 */
import { etfCompareTicker } from "./etfCompareParams.js";

/** AUM metric used to rank search results. */
export const ETF_COMPARE_AUM_METRIC_ID = "provider:marketCap";

/** Below this length only tickers are matched, names would match almost everything. */
export const ETF_COMPARE_SEARCH_NAME_MIN_LENGTH = 2;

/**
 * @param {string} query
 * @param {{ symbol: string, name?: string|null }} row
 */
function matchTier(query, row) {
  const q = query.toUpperCase();
  const ticker = etfCompareTicker(row.symbol).toUpperCase();
  if (ticker === q) return 0;
  if (ticker.startsWith(q)) return 1;
  if (query.length < ETF_COMPARE_SEARCH_NAME_MIN_LENGTH) return null;
  const name = String(row.name || "").toUpperCase();
  const at = name.indexOf(q);
  if (at === -1) return null;
  return at === 0 || /[^A-Z0-9]/.test(name[at - 1]) ? 2 : 3;
}

/**
 * @param {{
 *   query: string,
 *   rows: { symbol: string, name?: string|null }[],
 *   aumBySymbol?: Map<string, number>,
 *   limit: number,
 * }} input
 * @returns {{ symbol: string, ticker: string, name: string, aum: number|null }[]}
 */
export function rankEtfCompareSearchResults({ query, rows, aumBySymbol = new Map(), limit }) {
  const q = String(query || "").trim();
  if (!q) return [];
  return rows
    .map((row) => ({ row, tier: matchTier(q, row), aum: aumBySymbol.get(row.symbol) ?? null }))
    .filter((r) => r.tier != null)
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        (b.aum ?? -Infinity) - (a.aum ?? -Infinity) ||
        a.row.symbol.localeCompare(b.row.symbol)
    )
    .slice(0, limit)
    .map(({ row, aum }) => ({
      symbol: row.symbol,
      ticker: etfCompareTicker(row.symbol),
      name: row.name || etfCompareTicker(row.symbol),
      aum,
    }));
}
