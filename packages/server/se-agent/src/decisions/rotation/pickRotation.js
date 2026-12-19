import { finiteReading } from "../../shared/numbers.js";

/** Buy refusals that only selling a holding could clear. */
export const CAPACITY_REASONS = Object.freeze([
  "max_open_positions_exceeded",
  "max_deployed_exceeded",
  "reserved_cash_exceeded",
  "insufficient_cash",
]);
const CAPACITY_SET = new Set(CAPACITY_REASONS);

export function isCapacityRefusal(reason) {
  return CAPACITY_SET.has(reason);
}

export const ROTATION_DEFAULTS = Object.freeze({
  rotationCostPct: 0.8,
  rotationMarginPct: 2,
  rotationMinHoldDays: 5,
  rotationMaxPerWeek: 2,
  holdingFreshHours: 6,
});

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;

function setting(settings, key) {
  const n = Number(settings?.[key]);
  return Number.isFinite(n) && n >= 0 ? n : ROTATION_DEFAULTS[key];
}

/** Why one holding may not be rotated out, or null when it may. */
function holdingBlocker(holding, { candidate, now, minHold, freshMs }) {
  if (holding.action !== "HOLD") return "not_a_hold";
  if (finiteReading(holding.edgePct) == null) return "unscored";
  const checked = Date.parse(holding.checkedAt || "");
  if (!Number.isFinite(checked) || now.getTime() - checked > freshMs) return "stale_check";
  if (holding.sellableNow !== true) return "exchange_closed";
  if (holding.heldTradingDays == null || holding.heldTradingDays < minHold) return "held_too_short";
  if (holding.nearTarget === true) return "near_target";
  if (
    holding.bankRank != null &&
    candidate.bankRank != null &&
    Number(holding.bankRank) <= Number(candidate.bankRank)
  ) {
    return "ranks_above_candidate";
  }
  return null;
}

/**
 * Would selling the weakest holding to fund this candidate earn more, after costs?
 *
 * Rotate only when every gate holds: the buy was refused for capacity, the candidate is a bank
 * seat in the buy zone (it reached the buy step), the holding is a fresh, sellable HOLD held at
 * least `rotationMinHoldDays` trading days and not within one ATR of its target, it does not
 * rank above the candidate on the bank, the edge gap clears costs plus a margin, and fewer than
 * `rotationMaxPerWeek` rotations happened in the last seven days.
 *
 * @param {{
 *   candidate: { symbol: string, edgePct: number|null, bankRank?: number|null },
 *   holdings: Array<{ symbol: string, action: string, edgePct: number|null, checkedAt: string,
 *     sellableNow: boolean, heldTradingDays: number|null, nearTarget?: boolean,
 *     bankRank?: number|null }>,
 *   recentRotations?: Array<{ at: string }>,
 *   now?: Date,
 *   settings?: object,
 * }} input
 */
export function pickRotation(input) {
  const now = input.now instanceof Date ? input.now : new Date();
  const settings = input.settings || {};
  const candidate = input.candidate || {};
  const cost = setting(settings, "rotationCostPct");
  const margin = setting(settings, "rotationMarginPct");
  const hurdlePts = Math.round((cost + margin) * 100) / 100;
  const base = {
    candidate: candidate.symbol || null,
    candidateEdgePct: candidate.edgePct ?? null,
    hurdlePts,
  };
  if (finiteReading(candidate.edgePct) == null) {
    return { action: "KEEP", reason: "candidate_unscored", ...base };
  }
  const weekAgo = now.getTime() - WEEK_MS;
  const thisWeek = (input.recentRotations || []).filter((r) => Date.parse(r.at) >= weekAgo).length;
  if (thisWeek >= setting(settings, "rotationMaxPerWeek")) {
    return { action: "KEEP", reason: "weekly_limit", rotationsThisWeek: thisWeek, ...base };
  }
  const ctx = {
    candidate,
    now,
    minHold: setting(settings, "rotationMinHoldDays"),
    freshMs: setting(settings, "holdingFreshHours") * HOUR_MS,
  };
  const blocked = {};
  const eligible = [];
  for (const holding of input.holdings || []) {
    const why = holdingBlocker(holding, ctx);
    if (why) blocked[why] = (blocked[why] || 0) + 1;
    else eligible.push(holding);
  }
  if (!eligible.length) return { action: "KEEP", reason: "no_eligible_holding", blocked, ...base };
  const weakest = eligible.reduce((a, b) => (Number(b.edgePct) < Number(a.edgePct) ? b : a));
  const gapPts = Math.round((Number(candidate.edgePct) - Number(weakest.edgePct)) * 100) / 100;
  const result = {
    ...base,
    out: weakest.symbol,
    outEdgePct: weakest.edgePct,
    gapPts,
    blocked,
    eligible: eligible.length,
  };
  if (gapPts < hurdlePts) return { action: "KEEP", reason: "gap_below_hurdle", ...result };
  return { action: "ROTATE", reason: "edge_gap_clears_hurdle", ...result };
}
