export const DEFAULT_MAX_ITERATIONS = 8;

/** Order and assessment tools that wait for research (account, session, a non-empty screen). */
export const BLOCKED_UNTIL_RESEARCH = new Set([
  "assess_trade_decision",
  "calculate_trade_sizing_and_risk",
  "preview_limit_order",
  "place_limit_order",
]);

/**
 * Broker & order tools must NEVER be auto-retried across window rolls or tunnel reconnects.
 * Retrying an order or broker call after a timeout/error risks duplicate fills, OER penalties,
 * or IBKR rate-limit / lockout blocks.
 */
export const NON_RETRYABLE_BROKER_TOOLS = new Set([
  "get_broker_account_and_positions",
  "calculate_trade_sizing_and_risk",
  "resolve_broker_instrument",
  "preview_limit_order",
  "place_limit_order",
  "assess_trade_decision",
]);

/** A successful call to one of these ends a readiness pass's broker sequence. */
export const READINESS_CLEARING_TOOLS = new Set([
  "assess_trade_decision",
  "record_order_intent",
  "preview_limit_order",
  "place_limit_order",
]);

/** An open-market buy result that means no further buy can fit this pass. */
export const BUDGET_STOP_REASONS = new Set([
  "max_open_positions_exceeded",
  "reserved_cash_exceeded",
  "max_deployed_exceeded",
  "insufficient_cash",
  "budget_exhausted",
  "new_buys_halted",
  "daily_buy_cap",
]);

export const BROKER_HALT_REASONS = new Set(["account_unavailable", "broker_unavailable"]);

/** After a session / rate-limit halt the broker is not called again for this long. */
export const SESSION_RETRY_MS = 60 * 1000;
export const OPEN_MARKET_SCREEN_TTL_MS = 5 * 60 * 1000;
export const MAX_BUY_TRIES_PER_EXCHANGE = 6;
export const CLOSE_GUARD_WAIT_MS = 5000;
export const NET_RETRY_WAIT_MS = 1000;
export const MAX_NET_RETRIES = 2;
export const MAX_BAD_XML_RETRIES = 2;

export const STOPPED_TEXT = "The agent was stopped. The open case stays open.";
