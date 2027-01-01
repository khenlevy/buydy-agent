/**
 * Pure order blotter shape. No files. No HTML.
 */

const BROKER_REFUSAL = /^(ibkr_|gateway_503$|account_unavailable$)/i;

const PHRASES = {
  placed: "Placed",
  stop_loss_breached: "Stop hit",
  trailing_stop_breached: "Trailing stop hit",
  take_profit_reached: "Take profit",
  thesis_dcf_broken: "Thesis broken",
  cash_quality_broken: "Cash quality broken",
  ibkr_whatif_rejected: "No trading permission",
  ibkr_order_warning_refused: "Outside 3% band",
  ibkr_conid_unresolved: "Symbol unresolved",
  ibkr_contract_no_match: "No IBKR contract",
  ibkr_identity_mismatch: "Company not confirmed",
  ibkr_identity_ambiguous: "Several IBKR matches",
  ibkr_identity_unverified: "Company check waiting",
  ibkr_exchange_unmapped: "Exchange not set up at IBKR",
  ibkr_contract_lookup_error: "Contract lookup error",
  ibkr_lot_rules_unavailable: "Lot rules unavailable",
  lot_size_unknown: "Lot size unknown",
  ibkr_lot_size_exceeds_budget: "Below one lot",
  ibkr_exchange_market_data_required: "Market data required",
  ibkr_quote_above_valuation_band: "Quote above band",
  ibkr_quote_split_mismatch: "Quote split mismatch",
  ibkr_instrument_halted: "Instrument halted",
  ibkr_duplicate_order_cooldown: "Duplicate cooldown",
  gateway_503: "Gateway unavailable",
  account_unavailable: "Account unavailable",
};

/** Plain-language note for the blotter info icon. One sentence each. */
const NOTES = {
  placed: "IBKR accepted the order.",
  stop_loss_breached: "The live price crossed the stored stop, so the agent sold.",
  trailing_stop_breached:
    "The stock was in profit and fell from its peak by more than its usual daily moves, so the agent took the gain.",
  take_profit_reached: "The live price reached the stored target, so the agent sold.",
  thesis_dcf_broken: "The DCF case is no longer HIGH, so the agent sold.",
  cash_quality_broken: "Cash return or free-cash conversion turned negative, so the agent sold.",
  ibkr_whatif_rejected:
    "IBKR says this account cannot trade that product. This is a permission, not a missing listing.",
  ibkr_no_trading_permission: "IBKR says this account has no trading permission for that venue.",
  ibkr_no_market_data:
    "IBKR refused because this account has no market-data subscription for that venue.",
  ibkr_regulatory_reject:
    "IBKR refused on a regulatory rule (PRIIPs, KID, closing-only, or resident restriction).",
  ibkr_order_warning_refused:
    "IBKR's precaution stopped the order, usually because the limit was more than 3% from its reference price. The agent does not click through that warning.",
  ibkr_conid_unresolved: "The symbol never resolved to an IBKR contract id.",
  ibkr_identity_mismatch:
    "IBKR's contract does not clearly belong to this company, so it was not bought.",
  ibkr_identity_unverified:
    "The share ID service did not answer, so the company could not be confirmed yet.",
  ibkr_exchange_unmapped: "The agent has no IBKR code for this exchange, so it cannot buy there.",
  ibkr_identity_ambiguous: "Two IBKR contracts fit this company equally well, so none was bought.",
  ibkr_contract_no_match:
    "IBKR search returned no stock on the exchange this symbol uses. Other venues for the same company do not count. This is not a permission or regulatory block — those come back as their own reasons.",
  ibkr_contract_lookup_error:
    "The contract search failed before a match could be decided (gateway error, not a no-match).",
  ibkr_lot_rules_unavailable: "IBKR did not return a board-lot size, so the order was not sent.",
  lot_size_unknown: "Board lot could not be confirmed, so the order was not sent.",
  ibkr_lot_size_exceeds_budget:
    "After the live quote, one board lot cost more than the seat, so the quantity rounded to zero.",
  ibkr_exchange_market_data_required:
    "IBKR wants a market-data subscription before it will price this exchange.",
  ibkr_quote_above_valuation_band:
    "The live ask is more than 12% above the stored price, so the agent will not chase it.",
  ibkr_quote_split_mismatch:
    "The live quote and the stored price differ enough to look like a split, so the order was not sent.",
  ibkr_instrument_halted: "IBKR marked the instrument halted.",
  ibkr_duplicate_order_cooldown: "The same order was sent too recently, so this one was skipped.",
  gateway_503: "The gateway was briefly unavailable. This is transient.",
  account_unavailable: "The account summary could not be read, so no order was sent.",
};

/**
 * @param {unknown} value
 */
function finiteOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {string|null|undefined} reason
 */
function isBrokerRefusal(reason) {
  return typeof reason === "string" && BROKER_REFUSAL.test(reason);
}

/**
 * @param {object} [result]
 */
function reasonsOf(result = {}) {
  const codes = [result.reason, ...(Array.isArray(result.reasons) ? result.reasons : [])].filter(
    (code) => typeof code === "string" && code.trim()
  );
  return [...new Set(codes)];
}

/**
 * @param {object} [result]
 */
function orderSide(result = {}) {
  const fromAction = String(result.action || "").toUpperCase();
  if (fromAction === "BUY" || fromAction === "SELL") return fromAction;
  const fromOrder = String(result.order?.side || result.side || "").toUpperCase();
  if (fromOrder === "BUY" || fromOrder === "SELL") return fromOrder;
  const fromArgs = String(result.arguments?.side || "").toUpperCase();
  if (fromArgs === "BUY" || fromArgs === "SELL") return fromArgs;
  return null;
}

/**
 * @param {object} [result]
 */
function orderIdOf(result = {}) {
  for (const value of [
    result.fill?.orderId,
    result.fill?.ibkrOrderId,
    result.fill?.order_id,
    result.fill?.id,
    result.orderId,
    result.ibkrOrderId,
    result.resultSummary?.ibkrOrderId,
    result.resultSummary?.orderId,
    result.resultSummary?.order_id,
    result.order?.orderId,
    result.order?.ibkrOrderId,
  ]) {
    if (value == null || value === "") continue;
    return String(value);
  }
  return null;
}

/**
 * @param {object} [result]
 */
function qtyOf(result = {}) {
  return (
    finiteOrNull(result.order?.quantity) ??
    finiteOrNull(result.order?.qty) ??
    finiteOrNull(result.arguments?.quantity) ??
    finiteOrNull(result.arguments?.qty) ??
    finiteOrNull(result.quantity) ??
    finiteOrNull(result.qty) ??
    finiteOrNull(result.requestedShares) ??
    finiteOrNull(result.fill?.quantity) ??
    null
  );
}

/**
 * @param {object} [result]
 */
function priceOf(result = {}) {
  const fillPrice =
    finiteOrNull(result.fill?.avgFillPrice) ??
    finiteOrNull(result.fill?.fillPrice) ??
    finiteOrNull(result.fill?.usdLimitPrice) ??
    finiteOrNull(result.fill?.limitPrice) ??
    null;
  if (
    fillPrice != null &&
    String(result.fill?.status || "")
      .toLowerCase()
      .includes("fill")
  ) {
    return fillPrice;
  }
  return (
    finiteOrNull(result.order?.limitPrice) ??
    finiteOrNull(result.order?.price) ??
    finiteOrNull(result.arguments?.limitPrice) ??
    finiteOrNull(result.arguments?.price) ??
    finiteOrNull(result.limitPrice) ??
    finiteOrNull(result.price) ??
    fillPrice
  );
}

/**
 * @param {object} [result]
 */
function stopOf(result = {}) {
  return (
    finiteOrNull(result.order?.stopLossPrice) ??
    finiteOrNull(result.arguments?.stopLossPrice) ??
    finiteOrNull(result.stopLossPrice) ??
    finiteOrNull(result.stop) ??
    null
  );
}

/**
 * @param {object} [result]
 */
function symbolOf(result = {}) {
  const raw =
    result.symbol ||
    result.buydySymbol ||
    result.arguments?.buydySymbol ||
    result.arguments?.symbol ||
    result.fill?.buydySymbol ||
    null;
  const symbol = String(raw || "")
    .trim()
    .toUpperCase();
  return symbol || null;
}

/**
 * @param {object} [result]
 */
function reachedBroker(result = {}) {
  if (result.name === "place_limit_order") {
    if (result.ok === false) {
      const reason = String(result.error || result.reason || result.resultSummary?.reason || "");
      return isBrokerRefusal(reason) || isBrokerRefusal(String(result.resultSummary?.reason || ""));
    }
    return true;
  }
  if (result.placed === true) return true;
  const codes = reasonsOf(result);
  return codes.some((code) => isBrokerRefusal(code));
}

/**
 * @param {object} [result]
 */
function initialStatus(result = {}) {
  if (result.placed === true) {
    const fillStatus = String(result.fill?.status || "").toLowerCase();
    if (fillStatus.includes("fill")) return "filled";
    return "working";
  }
  if (result.name === "place_limit_order") {
    if (result.ok === false) return "refused";
    const fillStatus = String(
      result.resultSummary?.status || result.fill?.status || ""
    ).toLowerCase();
    if (fillStatus.includes("fill")) return "filled";
    return "working";
  }
  return "refused";
}

/**
 * One blotter row from a buy result, a sell result, or a place_limit_order tool trace.
 * Returns null when the call never reached the broker.
 *
 * @param {object} [result]
 * @param {{ now?: Date|string }} [opts]
 */
export function transactionRecord(result = {}, opts = {}) {
  if (!reachedBroker(result)) return null;
  const symbol = symbolOf(result);
  const side = orderSide(result) || (result.name === "place_limit_order" ? null : "BUY");
  if (!symbol || (side !== "BUY" && side !== "SELL")) return null;
  const at =
    opts.now instanceof Date
      ? opts.now.toISOString()
      : typeof opts.now === "string" && opts.now
        ? opts.now
        : typeof result.at === "string" && result.at
          ? result.at
          : new Date().toISOString();
  const id = orderIdOf(result) || `${symbol}|${side}|${at}`;
  const codes = reasonsOf(result);
  const specificBrokerReason =
    result.placed !== true && result.reason === "lot_size_unknown"
      ? codes.find((code) => isBrokerRefusal(code))
      : null;
  const reason =
    specificBrokerReason ||
    codes.find((code) => code && code !== "placed") ||
    codes[0] ||
    (result.ok === false ? String(result.error || "refused") : "placed");
  return {
    id: String(id),
    at,
    side,
    symbol,
    qty: qtyOf(result),
    price: priceOf(result),
    stop: stopOf(result),
    status: initialStatus(result),
    reason: String(reason || "placed"),
    why: transactionDecision(result),
    ...(side === "SELL"
      ? {
          benchmarkReturnPct: finiteOrNull(result.benchmarkReturnPct),
          excessReturnPct: finiteOrNull(result.excessReturnPct),
        }
      : {}),
  };
}

/**
 * @param {object[]} [positions]
 * @param {string} symbol
 */
function heldQty(positions, symbol) {
  const want = String(symbol || "")
    .trim()
    .toUpperCase();
  let total = 0;
  for (const row of Array.isArray(positions) ? positions : []) {
    const sym = String(row?.symbol || row?.buydySymbol || "")
      .trim()
      .toUpperCase();
    if (sym !== want) continue;
    const qty =
      finiteOrNull(row?.qty) ?? finiteOrNull(row?.quantity) ?? finiteOrNull(row?.position) ?? 0;
    if (qty > 0) total += qty;
  }
  return total;
}

/**
 * @param {object[]} [openOrders]
 * @param {string} id
 */
function stillOpen(openOrders, id) {
  const want = String(id || "");
  if (!want) return false;
  for (const row of Array.isArray(openOrders) ? openOrders : []) {
    const orderId = String(row?.ibkrOrderId || row?.orderId || row?.order_id || row?.id || "");
    if (orderId && orderId === want) return true;
  }
  return false;
}

/**
 * Move a working row when the open-order list and book are trusted.
 * Same id. New status only when the rule is sure.
 *
 * @param {object} row
 * @param {{
 *   openOrders?: object[],
 *   positions?: object[],
 *   trusted?: boolean,
 * }} [snap]
 */
export function advanceTransaction(row, snap = {}) {
  if (!row || row.status !== "working") return row;
  if (snap.trusted !== true) return row;
  if (stillOpen(snap.openOrders, row.id)) return row;
  // Seeded rows without a real broker id keep the composite key — do not cancel them
  // just because that key is absent from IBKR's open list.
  if (String(row.id).includes("|")) return row;

  const qty = heldQty(snap.positions, row.symbol);
  if (row.side === "BUY") {
    return { ...row, status: qty > 0 ? "filled" : "cancelled" };
  }
  if (row.side === "SELL") {
    return { ...row, status: qty <= 0 ? "filled" : "cancelled" };
  }
  return row;
}

/**
 * What the broker really filled. An order row holds the size and limit that were asked for. When
 * a holding came from exactly one filled buy and nothing was sold, the holding itself is that
 * fill, so its shares and average cost are written on the row once. Same array when nothing is new.
 *
 * @param {object[]} rows
 * @param {{ positions?: object[], openOrders?: object[] }} [snap]
 */
export function withConfirmedFills(rows, snap = {}) {
  const upper = (row) =>
    String(row?.symbol || row?.buydySymbol || "")
      .trim()
      .toUpperCase();
  const open = new Set((snap.openOrders || []).map(upper));
  const filled = new Map();
  for (const row of rows) {
    if (row.status !== "filled") continue;
    filled.set(upper(row), [...(filled.get(upper(row)) || []), row]);
  }
  let changed = false;
  const next = rows.map((row) => {
    const symbol = upper(row);
    const sole = filled.get(symbol)?.length === 1 && row.status === "filled" && row.side === "BUY";
    if (!sole || row.filledQty != null || open.has(symbol)) return row;
    const held = (snap.positions || []).filter((position) => upper(position) === symbol);
    const qty = finiteOrNull(held[0]?.qty);
    const avg = finiteOrNull(held[0]?.avg);
    // More shares than were ordered means some of them were not bought here.
    if (held.length !== 1 || !(qty > 0) || !(avg > 0) || !(qty <= Number(row.qty))) return row;
    changed = true;
    return { ...row, filledQty: qty, filledPrice: avg };
  });
  return changed ? next : rows;
}

/**
 * Write a close's return against the S&P 500 on the sale that closed it: the newest sell of the
 * symbol still without one. Same array when there is nothing to write.
 *
 * @param {object[]} rows newest first
 * @param {Array<{ buydySymbol?: string, benchmarkAttribution?: object }>} closed
 */
export function withCloseBenchmarks(rows, closed) {
  let next = rows;
  for (const outcome of closed || []) {
    const global = outcome?.benchmarkAttribution?.benchmarks?.global;
    if (finiteOrNull(global?.excessReturnPct) == null) continue;
    const symbol = symbolOf({ symbol: outcome.buydySymbol });
    const at = next.findIndex(
      (row) =>
        row.side === "SELL" &&
        row.symbol === symbol &&
        (row.status === "filled" || row.status === "working")
    );
    if (at < 0 || finiteOrNull(next[at].excessReturnPct) != null) continue;
    next = next.with(at, {
      ...next[at],
      benchmarkReturnPct: global.returnPct,
      excessReturnPct: global.excessReturnPct,
    });
  }
  return next;
}

/**
 * One short line for the page.
 *
 * @param {string|null|undefined} reason
 */
function phraseKey(reason) {
  const key = String(reason || "")
    .trim()
    .toLowerCase();
  if (PHRASES[key]) return key;
  if (PHRASES[reason]) return reason;
  return key;
}

export function transactionPhrase(reason) {
  const key = phraseKey(reason);
  if (!key) return "";
  return PHRASES[key] || String(reason);
}

/**
 * Hover text for the blotter info icon.
 *
 * @param {string|null|undefined} reason
 */
export function transactionOutcomeNote(reason) {
  const key = phraseKey(reason);
  if (!key) return "";
  return NOTES[key] || "The agent recorded this reason and did not send the order.";
}

/**
 * Why the agent tried this order: the stored thesis, without the side prefix.
 *
 * @param {object} [result]
 */
export function transactionDecision(result = {}) {
  const raw = result.why || result.thesis || result.order?.thesis || result.arguments?.thesis || "";
  return String(raw)
    .replace(/^(BUY|SELL|HOLD)\s+[^:]+:\s*/i, "")
    .replace(/^Thesis:\s*/i, "")
    .replace(/\s*·\s*R:R\s+[0-9.]+/gi, "")
    .replace(/\s*·\s*Next cap\s+.*$/i, "")
    .replace(/\s*Open-market heatmap ready row\.?\s*/gi, " ")
    .trim();
}
