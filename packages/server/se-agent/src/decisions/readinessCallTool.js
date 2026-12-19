/**
 * Broker tool order for a seated READINESS pass (no open research case).
 */
export const READINESS_BROKER_SEQUENCE = Object.freeze([
  "get_broker_account_and_positions",
  "get_exchange_session",
  "assess_trade_decision",
]);

const READINESS_ALLOWED = new Set(READINESS_BROKER_SEQUENCE);

/**
 * Tools that may run while `pass.readinessSymbol` is set.
 *
 * @param {string} name
 */
export function isReadinessBrokerTool(name) {
  return READINESS_ALLOWED.has(name);
}

/**
 * Next broker tool for a readiness pass from tools already executed this pass.
 *
 * @param {string} [readinessSymbol]
 * @param {Set<string>|Iterable<string>} [seen]
 * @returns {{ tool: string, input: object } | null}
 */
export function deriveReadinessBrokerTool(readinessSymbol, seen) {
  const symbol = String(readinessSymbol || "")
    .trim()
    .toUpperCase();
  if (!symbol) return null;
  const has = (name) => {
    if (seen instanceof Set) return seen.has(name);
    if (seen && typeof seen[Symbol.iterator] === "function") return [...seen].includes(name);
    return false;
  };
  if (!has("get_broker_account_and_positions")) {
    return { tool: "get_broker_account_and_positions", input: {} };
  }
  if (!has("get_exchange_session")) {
    return { tool: "get_exchange_session", input: { symbols: [symbol] } };
  }
  if (!has("assess_trade_decision")) {
    return { tool: "assess_trade_decision", input: { buydySymbol: symbol, side: "BUY" } };
  }
  return null;
}

/**
 * Fingerprint one trader JSON reply for CALL_TOOL stall detection.
 *
 * @param {string} text
 */
export function callToolReplyFingerprint(text) {
  return String(text || "").trim();
}

/**
 * Count consecutive identical CALL_TOOL emits with no tool receipt.
 *
 * @param {{ count?: number, fingerprint?: string }} prior
 * @param {string} text
 * @param {boolean} toolReceiptThisTurn
 * @param {number} [limit]
 */
export function trackCallToolStall(prior, text, toolReceiptThisTurn, limit = 5) {
  if (toolReceiptThisTurn) {
    return { count: 0, fingerprint: "", shouldBreak: false };
  }
  const fp = callToolReplyFingerprint(text);
  if (!fp) {
    return { count: 0, fingerprint: "", shouldBreak: false };
  }
  const prev = prior?.fingerprint === fp ? Number(prior.count) || 0 : 0;
  const count = prev + 1;
  return {
    count,
    fingerprint: fp,
    shouldBreak: count >= limit,
  };
}
