/**
 * Message IDs from IBKR's Suppressible MessageIds list that indicate abnormal risk,
 * missing market data, size/value/price-percentage fat-finger breaches, wrong/omnibus
 * accounts, or unsupported order types — never auto-confirmed. One exception: o163 on a buy
 * whose limit was just matched to IBKR's real-time price (`limitMatchesLiveQuote`).
 */
export const IBKR_BLOCKED_WARNING_IDS = Object.freeze(
  new Set([
    "o163", // Order exceeds price percentage limit
    "o382", // Value exceeds tick size limit
    "o451", // Order value estimate exceeds Total Value Limit
    "o2136", // Mixed allocation order warning
    "o2137", // Cross side order warning
    "o2165", // Fractional trading outside regular trading hours
    "o10082", // Called Bond warning
    "o10138", // Order size modification exceeds limit
    "o10151", // Market order risk warning (Buydy permits LMT parent orders only)
    "o10164", // Cash quantity best-efforts warning
    "o10223", // Cash quantity confirmation
    "o10288", // Crypto market order warning
    "o10332", // OSL crypto warning
    "o10333", // Option exercise warning
    "o10334", // Omnibus account instead of selected account
    "o10336", // Heightened illiquidity risk warning
    "p6", // Distributed over multiple accounts
    "p12", // Disruptive order / Price Management Algo prompt
  ])
);

/**
 * Benign precautionary disclosures expected on standard risk-gated LMT + STP bracket orders.
 */
export const IBKR_SAFE_BRACKET_WARNING_IDS = Object.freeze(
  new Set([
    "o403", // Marketable limit order may trigger and fill immediately
    "o10152", // Standard stop-order activation risk disclosure (for bracket STP leg)
    "o10153", // Exchange mandatory cap price protection notice
    "o10331", // Standard stop-order submission disclosure (for bracket STP leg)
  ])
);

/** IBKR's 3% price-percentage prompt. */
const PRICE_BAND_ID = "o163";
/** IBKR's share-count Size Limit prompt. */
const SHARE_COUNT_SIZE_LIMIT_ID = "o383";
/** IBKR's "order without market data" prompt. */
const NO_MARKET_DATA_ID = "o354";

const DANGEROUS_WARNING_PATTERNS = [
  /exceeds the (price percentage|size|total value|tick size|size modification) limit/i,
  /insufficient (margin|funds|cash|equity|buying power)|margin deficit|liquidat/i,
  /freerid|good[- ]faith violation|pattern day|cash account.*violation/i,
  /omnibus account|multiple accounts|mixed allocation/i,
  /short sale|locate required|hard to borrow/i,
  /fractional|cash quantity/i,
  /restricted|closing only|halted|suspended|disruptive/i,
];

const NO_SUBSCRIPTION_MARKET_DATA_PATTERNS = [
  /without (having )?market data/i,
  /market data is not available/i,
];

const SAFE_WARNING_TEXT_PATTERNS = [
  /price collar/i,
  /stop order/i,
  /mandatory cap price/i,
  /fill immediately/i,
];

function replyMessageIds(replyItem) {
  return [
    ...(Array.isArray(replyItem.messageIds) ? replyItem.messageIds : []),
    ...(typeof replyItem.messageId === "string" ? [replyItem.messageId] : []),
  ]
    .map((id) => String(id || "").trim())
    .filter(Boolean);
}

function replyMessages(replyItem) {
  let raw = [];
  if (Array.isArray(replyItem.message)) raw = replyItem.message;
  else if (replyItem.message) raw = [replyItem.message];
  return raw.map((m) => String(m || "").trim()).filter(Boolean);
}

function textMatchesAny(text, patterns) {
  return text.length > 0 && patterns.some((re) => re.test(text));
}

/**
 * Ordered verdict rules. The first rule returning a `[confirmAllowed, reasonCode]` pair wins.
 * Order matters: blocked ids beat everything; o383 is resolved before the dangerous-text pass
 * because its text matches the generic "size limit" pattern.
 *
 * @type {Array<(ctx: { ids: string[], text: string, options: object }) => [boolean, string] | null>}
 */
const VERDICT_RULES = [
  ({ options }) =>
    options.autoConfirmOrderWarnings === false ? [false, "auto_confirm_disabled"] : null,
  // o163 alone, on a buy whose limit was just matched to IBKR's real-time price.
  ({ ids, options }) =>
    options.limitMatchesLiveQuote === true &&
    ids.length > 0 &&
    ids.every((id) => id === PRICE_BAND_ID)
      ? [true, "limit_matches_live_quote"]
      : null,
  ({ ids }) => {
    const blocked = ids.find((id) => IBKR_BLOCKED_WARNING_IDS.has(id));
    return blocked ? [false, `blocked_message_id:${blocked}`] : null;
  },
  // o383 is IBKR's share-count Size Limit prompt. It matches the generic "size limit"
  // danger text, so resolve it before the dangerous-text pass. Confirm only when
  // Buydy already validated the limit price for this order.
  ({ ids, options }) => {
    const shareCountWarningOnly =
      ids.includes(SHARE_COUNT_SIZE_LIMIT_ID) &&
      ids.every((id) => id === SHARE_COUNT_SIZE_LIMIT_ID || !IBKR_BLOCKED_WARNING_IDS.has(id));
    return shareCountWarningOnly && options.priceValidatedByBuydy === true
      ? [true, "tranche_share_count"]
      : null;
  },
  ({ text }) =>
    DANGEROUS_WARNING_PATTERNS.some((pattern) => pattern.test(text))
      ? [false, "dangerous_warning_text"]
      : null,
  ({ ids, text, options }) => {
    const noMarketData =
      ids.includes(NO_MARKET_DATA_ID) || textMatchesAny(text, NO_SUBSCRIPTION_MARKET_DATA_PATTERNS);
    if (!noMarketData) return null;
    // Confirm only when Buydy already checked the limit against the stored range.
    return options.priceValidatedByBuydy === true
      ? [true, "buydy_eodhd_price_validated_no_ibkr_stream"]
      : [false, `blocked_message_id:${NO_MARKET_DATA_ID}`];
  },
  ({ ids, text }) => {
    const allIdsKnownSafe =
      ids.length > 0 && ids.every((id) => IBKR_SAFE_BRACKET_WARNING_IDS.has(id));
    return allIdsKnownSafe || textMatchesAny(text, SAFE_WARNING_TEXT_PATTERNS)
      ? [true, "safe_precautionary_notice"]
      : null;
  },
];

/** True when a refused warning was the 3% price prompt and nothing else. */
export function isPriceBandWarningOnly(verdict) {
  const ids = verdict?.messageIds || [];
  return ids.length > 0 && ids.every((id) => id === PRICE_BAND_ID);
}

/**
 * Classifies an IBKR `/orders` precautionary warning reply item (`{ id, messageIds, message }`)
 * to prevent blind force-confirmation of dangerous margin, market-data, fat-finger, or account warnings.
 *
 * Same verdict on a paper account and a live account. Dangerous warnings are refused.
 * A known-safe notice is confirmed. A missing-market-data notice is confirmed only when
 * Buydy already validated the limit price.
 *
 * @param {object} replyItem
 * @param {{ autoConfirmOrderWarnings?: boolean, priceValidatedByBuydy?: boolean, limitMatchesLiveQuote?: boolean }} [options]
 * @returns {{ confirmAllowed: boolean, reasonCode: string, messageIds: string[], messages: string[] }}
 */
export function classifyIbkrOrderReply(replyItem = {}, options = {}) {
  const ids = replyMessageIds(replyItem);
  const messages = replyMessages(replyItem);
  const ctx = { ids, text: messages.join(" | "), options };
  let outcome = null;
  for (const rule of VERDICT_RULES) {
    outcome = rule(ctx);
    if (outcome) break;
  }
  const [confirmAllowed, reasonCode] = outcome || [false, "unrecognized_order_warning"];
  return { confirmAllowed, reasonCode, messageIds: ids, messages };
}
