import { ibkrError } from "../shared/ibkrError.js";

/**
 * Why IBKR will not trade a name for this account. These are account/venue facts (trading
 * permissions, market-data subscriptions, regulation), not order mistakes, so a caller
 * cools the whole exchange down instead of retrying the next name there.
 */
export const IBKR_VENUE_REFUSAL_REASONS = Object.freeze({
  noTradingPermission: "ibkr_no_trading_permission",
  noMarketData: "ibkr_no_market_data",
  regulatoryReject: "ibkr_regulatory_reject",
});

/** IBKR's "order without market data" prompt (Suppressible MessageIds). */
const NO_MARKET_DATA_MESSAGE_ID = "o354";

/** First match wins. Texts are the ones the Client Portal gateway returns on whatif / orders. */
const VENUE_REFUSAL_RULES = Object.freeze([
  [
    IBKR_VENUE_REFUSAL_REASONS.noTradingPermission,
    /no trading permission|trading permissions? (is |are )?(not|missing|required)|not (been )?granted .*permission|permission(s)? (to trade|denied)/i,
  ],
  [
    IBKR_VENUE_REFUSAL_REASONS.noMarketData,
    /without (having )?market data|market data (is )?not (available|subscribed)|market data (subscription|permission)s? (is |are )?(required|missing)|no market data permission/i,
  ],
  [
    IBKR_VENUE_REFUSAL_REASONS.regulatoryReject,
    /closing[- ]only|regulat|not (allowed|permitted|eligible) (for|to|in)|restricted (for|to|from)|PRIIPs?|key information document|\bKID\b|cannot be traded (by|for|in)|residents? (of|are)/i,
  ],
]);

const ACCOUNT_ID_PATTERN = /\b(U|DU|DF|F)\d{5,}\b/g;

/** IBKR's text with account ids masked; capped for logs and the audit file. */
export function redactIbkrMessage(text) {
  return String(text || "")
    .replace(ACCOUNT_ID_PATTERN, "[account]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

/**
 * The venue reason for an IBKR refusal, or null when it is not a permission, market-data or
 * regulatory refusal (a size warning, a 503, a halt stay what they are).
 *
 * @param {Error & { code?: string, warningVerdict?: { reasonCode?: string, messageIds?: string[] } } | string} errorOrText
 * @returns {string|null}
 */
export function classifyIbkrVenueRefusal(errorOrText) {
  if (!errorOrText) return null;
  if (typeof errorOrText === "object") {
    const verdict = errorOrText.warningVerdict || {};
    const ids = Array.isArray(verdict.messageIds) ? verdict.messageIds : [];
    if (
      ids.includes(NO_MARKET_DATA_MESSAGE_ID) ||
      verdict.reasonCode === `blocked_message_id:${NO_MARKET_DATA_MESSAGE_ID}`
    ) {
      return IBKR_VENUE_REFUSAL_REASONS.noMarketData;
    }
  }
  const text = typeof errorOrText === "string" ? errorOrText : String(errorOrText.message || "");
  for (const [reason, pattern] of VENUE_REFUSAL_RULES) {
    if (pattern.test(text)) return reason;
  }
  return null;
}

/**
 * Re-throwable `IBKR_VENUE_REFUSED` for a classified refusal, else the original error.
 * Keeps IBKR's own code and its (redacted) text so the caller can log and audit both.
 *
 * @param {Error & { code?: string, statusCode?: number }} error
 * @param {string} [symbol]
 */
export function asVenueRefusalError(error, symbol = "") {
  const venueReason = classifyIbkrVenueRefusal(error);
  if (!venueReason) return error;
  const ibkrMessage = redactIbkrMessage(error?.message);
  return ibkrError(
    `IBKR refused ${symbol || "order"} (${venueReason}): ${ibkrMessage}`,
    "IBKR_VENUE_REFUSED",
    error?.statusCode || 400,
    { venueReason, ibkrCode: error?.code || null, ibkrMessage }
  );
}

/**
 * IBKR can answer `POST /orders` with `{ error }` (or `[{ error }]`) instead of an order id.
 * That is a rejection, never a submitted order.
 *
 * @param {unknown} response
 * @param {string} symbol
 */
export function assertOrderResponseAccepted(response, symbol) {
  const first = Array.isArray(response) ? response[0] : response;
  const text = first && typeof first === "object" ? first.error || first.message : null;
  const rejected =
    first && typeof first === "object" && first.error != null && !first.order_id && !first.orderId;
  if (!rejected) return;
  throw ibkrError(
    `IBKR order rejected (${symbol}): ${redactIbkrMessage(text)}`,
    "IBKR_ORDER_REJECTED",
    400
  );
}
