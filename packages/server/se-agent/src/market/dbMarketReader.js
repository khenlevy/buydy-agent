/**
 * Caps and key cleaning for market reads. The product-database reader lives in
 * `@buydy/se-agent-owner`. The local agent calls the same reads over HTTP.
 */
export const AGENT_OPPORTUNITY_INDEX = "agent_opportunity_index";
export const TRACKED_INDEXES = "tracked_indexes";
/** Most fund rows one exchange offers the trader. */
export const INDEX_ETF_LIMIT = 5;
/** Request caps the API enforces. */
export const MARKET_READ_MAX_SYMBOLS = 200;
export const MARKET_READ_MAX_EXCHANGES = 24;

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/** Unique upper-case strings, at most `max`. */
export function cleanMarketKeys(values, max) {
  return [...new Set((Array.isArray(values) ? values : []).map(upper).filter(Boolean))].slice(
    0,
    max
  );
}
