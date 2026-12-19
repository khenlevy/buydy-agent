import { TRACKED_INDEX_MARKETS } from "./trackedIndexRegistry.js";

function stressLabel(key) {
  const text = String(key || "").trim();
  if (/^(12m|1Y|1y)$/i.test(text)) return "1Y";
  if (/^6m$/i.test(text)) return "6M";
  return null;
}

/**
 * One benchmark line from a stored index snapshot. No price is invented.
 * A missing snapshot says the regime was not loaded.
 *
 * @param {{ symbol?: string, touched?: string, nearLows?: string[] }|null|undefined} snapshot
 */
export function indexRegimeLine(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return "INDEX_REGIME: not loaded";
  const symbol = String(snapshot.symbol || "").trim();
  const keys = [
    ...(Array.isArray(snapshot.nearLows) ? snapshot.nearLows : []),
    snapshot.touched,
  ].filter((key) => key != null && String(key).trim() !== "");
  const pretty = keys.map(stressLabel).find(Boolean);
  if (pretty) {
    return `INDEX_REGIME: ${symbol || "benchmark"} is at a stored ${pretty} low.`;
  }
  if (!symbol) return "INDEX_REGIME: not loaded";
  return `INDEX_REGIME: ${symbol} has no stored 6M or 1Y low.`;
}

/**
 * First catalog index for a listing market. Matching is market or country code.
 *
 * @param {string} exchange
 */
export function headlineIndexForExchange(exchange) {
  const key = String(exchange || "")
    .trim()
    .toUpperCase();
  if (!key) return null;
  const market = TRACKED_INDEX_MARKETS.find(
    (row) =>
      String(row.marketCode || "").toUpperCase() === key ||
      String(row.countryCode || "").toUpperCase() === key
  );
  const index = market?.indexes?.[0];
  if (!index?.symbol) return null;
  return { symbol: index.symbol, marketCode: market.marketCode };
}
