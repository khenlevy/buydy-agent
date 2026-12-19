/** Collapse ETF label rows to one row per symbol, preferring buyback membership with a score. */

/** True when `row` should replace the row already kept for its symbol. */
function replacesCurrent(row, current) {
  if (!current) return true;
  if (!row.buyback) return false;
  if (!current.buyback) return true;
  return current.opportunityScore == null && row.opportunityScore != null;
}

/**
 * One row per symbol. A buyback membership replaces any other label.
 *
 * @param {Array<{ symbol: string, buyback?: boolean, opportunityScore?: number|null }>} rows
 */
export function foldEtfLabelRows(rows = []) {
  const bySymbol = new Map();
  for (const row of rows) {
    if (!row?.symbol) continue;
    if (replacesCurrent(row, bySymbol.get(row.symbol))) {
      bySymbol.set(row.symbol, row);
    }
  }
  return [...bySymbol.values()];
}
