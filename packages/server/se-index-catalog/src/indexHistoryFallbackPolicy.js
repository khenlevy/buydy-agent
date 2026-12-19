/** Only South Africa uses Yahoo history fallback today (J200.JSE / ^J200.JO). */
export const YAHOO_HISTORY_FALLBACK_MARKET_CODE = "ZA";

/**
 * @param {{ historyFallback?: string | null, marketCode?: string | null, yahooSymbol?: string | null } | null | undefined} trackedIndex
 * @returns {boolean}
 */
export function shouldUseYahooHistoryFallback(trackedIndex) {
  return (
    trackedIndex?.historyFallback === "yahoo" &&
    trackedIndex?.marketCode === YAHOO_HISTORY_FALLBACK_MARKET_CODE &&
    Boolean(trackedIndex?.yahooSymbol)
  );
}

/**
 * Fail fast if registry marks a non-ZA index for Yahoo fallback.
 *
 * @param {{ symbol?: string, historyFallback?: string | null }} index
 * @param {string} marketCode
 */
export function assertYahooFallbackMarket(index, marketCode) {
  if (index.historyFallback === "yahoo" && marketCode !== YAHOO_HISTORY_FALLBACK_MARKET_CODE) {
    throw new Error(
      `Yahoo history fallback is ${YAHOO_HISTORY_FALLBACK_MARKET_CODE}-only; ` +
        `${index.symbol ?? "unknown"} is registered under ${marketCode}`
    );
  }
}
