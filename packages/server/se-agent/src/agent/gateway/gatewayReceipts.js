/**
 * A refused research call: the model gets a receipt and a summary, and nothing is fetched.
 *
 * @param {string|null} symbol
 * @param {string} summary
 * @param {string|null} [next] the name the gate wants researched instead; the controller
 *   deep-dives it on the next turn rather than letting the model pick again
 * @param {string|null} [nextTool] a tool the gate wants run first (a fresh screen); the
 *   controller runs it on the next turn
 */
export function blockedReceipt(symbol, summary, next = null, nextTool = null) {
  return {
    action: "RETURN_RECEIPT",
    executed: false,
    blocked: true,
    cached: false,
    content: {
      blocked: true,
      symbol,
      summary,
      ...(next ? { next } : {}),
      ...(nextTool ? { nextTool } : {}),
    },
    progress: null,
  };
}

/** A refused call whose answer is already stored on the case. */
export function cachedBlockedReceipt(symbol, summary) {
  return {
    action: "RETURN_RECEIPT",
    executed: false,
    blocked: true,
    cached: true,
    content: { blocked: true, cached: true, symbol, summary },
    progress: null,
  };
}

/** Summary when no fresh name is left after a refused or repeated search. */
export function differentScreen(symbol, state) {
  const why = symbol ? `${symbol} is ${state}. ` : "That search is already saved. ";
  return `${why}Run a stock screen with a different view. The last screen's names are already closed.`;
}
