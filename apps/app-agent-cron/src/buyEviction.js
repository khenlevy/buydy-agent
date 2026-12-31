const UNPLACEABLE_BUY_REASONS = new Set([
  "EXCEEDS_LOT_BUDGET",
  "ibkr_conid_unresolved",
  "ibkr_exchange_market_data_required",
  "ibkr_lot_size_exceeds_budget",
  "ibkr_quote_above_valuation_band",
  "ibkr_quote_split_mismatch",
  "ibkr_order_warning_refused",
  "ibkr_venue_refused",
  "ibkr_whatif_rejected",
]);

const UNPLACEABLE_LOT_UNKNOWN_CAUSES = new Set([
  "ibkr_contract_no_match",
  "ibkr_contract_pinned_elsewhere",
  "ibkr_exchange_unmapped",
  "ibkr_identity_ambiguous",
  "ibkr_identity_mismatch",
]);

const UNPLACEABLE_RISK_REASONS = new Set([
  "isin_unresolved",
  "currency_unresolved",
  "fundamentals_stale",
  "fx_unresolved",
  "policy_avoid",
  "policy_rule",
]);

/**
 * Drop a name the broker cannot place. A 503, a logged-out gateway, or a transient
 * contract/rules lookup error stays on the board. "No trading permissions" arrives as
 * `ibkr_whatif_rejected` or `ibkr_venue_refused`.
 *
 * @param {{ symbol?: string, placed?: boolean, reason?: string, reasons?: string[] }} buyRes
 */
export function shouldEvictUnplaceableBuy(buyRes) {
  if (!buyRes?.symbol || buyRes.placed === true) return false;
  if (UNPLACEABLE_BUY_REASONS.has(buyRes.reason)) return true;
  if (buyRes.reason === "lot_size_unknown" && Array.isArray(buyRes.reasons)) {
    return buyRes.reasons.some((cause) => UNPLACEABLE_LOT_UNKNOWN_CAUSES.has(cause));
  }
  if (buyRes.reason !== "risk_gate" || !Array.isArray(buyRes.reasons)) return false;
  return buyRes.reasons.some((reason) => UNPLACEABLE_RISK_REASONS.has(reason));
}

/**
 * Refusals that prove a seat's thesis is gone on freshly read data. `quality_bar` carries a
 * code only for a reading that is present and fails, so a missing reading keeps the seat.
 * `trade_plan_unavailable` carries its plan gap; a missing ATR or entry price keeps the seat.
 */
const STALE_SEAT_REASONS = Object.freeze({
  quality_bar: new Set(["dcf_quality_below_bar", "dcf_upside_below_bar"]),
  trade_plan_unavailable: new Set(["target_not_above_stop", "missing_fair_value"]),
});

/**
 * True when the buy was refused because the fresh stored data no longer supports the seat.
 *
 * @param {{ symbol?: string, placed?: boolean, reason?: string, reasons?: string[] }} buyRes
 */
export function shouldEvictStaleSeat(buyRes) {
  if (!buyRes?.symbol || buyRes.placed === true || !Array.isArray(buyRes.reasons)) return false;
  const codes = STALE_SEAT_REASONS[buyRes.reason];
  return codes ? buyRes.reasons.some((code) => codes.has(code)) : false;
}

/**
 * Why a refused name leaves the bank, or null when it stays.
 *
 * @param {object} buyRes
 * @returns {"unplaceable_seat_evicted"|"stale_seat_evicted"|null}
 */
export function seatEvictionReason(buyRes) {
  if (shouldEvictUnplaceableBuy(buyRes)) return "unplaceable_seat_evicted";
  return shouldEvictStaleSeat(buyRes) ? "stale_seat_evicted" : null;
}
