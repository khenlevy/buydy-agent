/**
 * IBKR truncates some listings (`BANDHANBN` for `BANDHANBNK.NSE`).
 * An exact code match wins. A single longer code with the same suffix is the listing.
 * Two longer codes stay unresolved.
 *
 * @param {string} ticker
 * @param {string} suffix
 * @param {Array<{ symbol?: string }>} suggestions
 * @returns {string|null}
 */
export function pickCanonicalListing(ticker, suffix, suggestions) {
  const code = String(ticker || "")
    .trim()
    .toUpperCase();
  const venue = String(suffix || "")
    .trim()
    .toUpperCase();
  if (!code || !venue) return null;
  const rows = [];
  for (const item of suggestions || []) {
    const symbol = String(item?.symbol || "")
      .trim()
      .toUpperCase();
    const dot = symbol.lastIndexOf(".");
    if (dot <= 0) continue;
    const itemCode = symbol.slice(0, dot);
    const itemSuffix = symbol.slice(dot + 1);
    if (itemSuffix !== venue) continue;
    if (itemCode !== code && !itemCode.startsWith(code)) continue;
    rows.push({ symbol, itemCode });
  }
  const exact = rows.filter((row) => row.itemCode === code);
  if (exact.length === 1) return exact[0].symbol;
  const longer = rows.filter(
    (row) => row.itemCode.startsWith(code) && row.itemCode.length > code.length
  );
  if (exact.length === 0 && longer.length === 1) return longer[0].symbol;
  return null;
}

/**
 * Repairs held symbols whose IBKR ticker is shorter than the Buydy code.
 * Rows already pinned by conid are left alone. Tickers under 9 characters
 * are not treated as truncated.
 *
 * @param {Array<object>} rows
 * @param {{ searchStocksAndUniverse?: Function }} provider
 */
export async function repairIbkrHeldSymbols(rows, provider) {
  const next = [];
  let changed = false;
  for (const row of rows || []) {
    const symbol = String(row?.buydySymbol || row?.symbol || "")
      .trim()
      .toUpperCase();
    const dot = symbol.lastIndexOf(".");
    const ticker = dot > 0 ? symbol.slice(0, dot) : "";
    const suffix = dot > 0 ? symbol.slice(dot + 1) : "";
    if (
      row?.mappedBy === "conid" ||
      ticker.length < 9 ||
      !suffix ||
      typeof provider?.searchStocksAndUniverse !== "function"
    ) {
      next.push(row);
      continue;
    }
    try {
      const found = await provider.searchStocksAndUniverse({ query: ticker });
      const canonical = pickCanonicalListing(ticker, suffix, found?.suggestions);
      if (canonical && canonical !== symbol) {
        changed = true;
        next.push({
          ...row,
          symbol: canonical,
          buydySymbol: canonical,
          repairedFrom: symbol,
        });
        continue;
      }
    } catch {
      /* keep the IBKR ticker when search is down */
    }
    next.push(row);
  }
  return { rows: next, changed };
}
