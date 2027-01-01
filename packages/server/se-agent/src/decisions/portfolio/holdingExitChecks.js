import { BUY_QUALITY_CASH_IDS } from "../buyQualityBar.js";
import { isCashStatementStale } from "../../research/readingFreshness.js";
import { finiteReading } from "../../shared/numbers.js";
import { fmtNum, fmtPct } from "./promptNumbers.js";

/** Minimum stored DCF upside (percent points) to keep a long without a maintenance sell. */
export const MAINTENANCE_UPSIDE_FLOOR_PCT = 35;

const MAINTENANCE_UPSIDE_FLOOR = MAINTENANCE_UPSIDE_FLOOR_PCT / 100;

/** Reasons that may justify a sell. A realized close without one of these is a missing reason. */
export const SELL_EXIT_REASON_CODES = Object.freeze([
  "stop_loss_breached",
  "trailing_stop_breached",
  "take_profit_reached",
  "thesis_dcf_broken",
  "cash_quality_broken",
  "entry_bar_lost",
  "entry_edge_halved",
  "maintenance_upside_floor",
  "upside_below_maintenance_floor",
  "broker_exit",
]);

const SELL_EXIT_REASON_SET = new Set(SELL_EXIT_REASON_CODES);

export function sellExitReasonCodes(codes) {
  return (Array.isArray(codes) ? codes : []).filter((code) => SELL_EXIT_REASON_SET.has(code));
}

const CASH_QUALITY_FIELDS = Object.freeze(["cashRoe", "cfoToNetIncome", "fcfConversion"]);

function exit(reason, detail) {
  return { reason, detail };
}

function upsideDetail(h) {
  const versus =
    h.splitFairValue != null && h.referencePrice != null
      ? ` (price ${fmtNum(h.referencePrice)} vs FV ${fmtNum(h.splitFairValue)})`
      : "";
  return `DCF upside ${fmtPct(h.upside)} < 0${versus}`;
}

function stopLossCheck(h) {
  if (h.brokerProtected) return null;
  if (h.activeStop == null || h.exitPrice == null || h.exitPrice > h.activeStop) return null;
  return exit("stop_loss_breached", `price ${fmtNum(h.exitPrice)} <= stop ${fmtNum(h.activeStop)}`);
}

/** Runs beside a broker stop too: that one still sits at its first, lower level. */
function trailingStopCheck(h) {
  if (!h.winner?.trailHit) return null;
  return exit(
    "trailing_stop_breached",
    `price ${fmtNum(h.exitPrice)} <= trailing stop ${fmtNum(h.winner.trailStop)} (peak ${fmtNum(h.winner.highWater)}, cost ${fmtNum(h.winner.cost)})`
  );
}

function takeProfitCheck(h) {
  if (h.brokerProtected) return null;
  if (h.plannedTarget == null || h.exitPrice == null || h.exitPrice < h.plannedTarget) return null;
  return exit(
    "take_profit_reached",
    `price ${fmtNum(h.exitPrice)} >= target ${fmtNum(h.plannedTarget)}`
  );
}

/** N/A quality, a thesis delta break, or negative upside. N/A always breaks the thesis. */
function thesisDcfCheck(h) {
  const naQuality = h.quality === "N/A";
  if (!(naQuality || !h.delta.ok || (h.upside != null && h.upside < 0))) return null;
  if (naQuality) {
    return exit(
      "thesis_dcf_broken",
      `DCF quality N/A${h.dcfReasonCode ? ` (${h.dcfReasonCode})` : ""}`
    );
  }
  return exit("thesis_dcf_broken", upsideDetail(h));
}

function negativeCashReadings(metrics, now) {
  const storedCash = metrics.cashQuality;
  const negative = [];
  // A statement over 18 months old says nothing about the business today: missing, not broken.
  if (isCashStatementStale(storedCash, now)) return negative;
  if (!storedCash) {
    for (const id of BUY_QUALITY_CASH_IDS) {
      const val = finiteReading(metrics[id]);
      if (val != null && val <= 0) negative.push(`${id} ${fmtNum(val, 3)}`);
    }
    return negative;
  }
  const storedQuality = String(storedCash.quality || "").toUpperCase();
  if (storedQuality === "N/A") return negative;
  if (storedQuality === "LOW") negative.push("quality LOW");
  for (const field of CASH_QUALITY_FIELDS) {
    const val = finiteReading(storedCash[field]);
    if (val != null && val <= 0) negative.push(`${field} ${fmtNum(val, 3)}`);
  }
  return negative;
}

function cashQualityCheck(h) {
  const negative = negativeCashReadings(h.metrics, h.now);
  if (!negative.length) return null;
  return exit("cash_quality_broken", `cash quality turned negative (${negative.join(", ")})`);
}

function entryBarCheck(h) {
  if (!h.quality || h.quality === "HIGH" || h.quality === "N/A") return null;
  return exit("entry_bar_lost", `entry edge gone (DCF quality ${h.quality} is no longer HIGH)`);
}

function maintenanceFloorCheck(h) {
  if (h.upside == null || h.upside >= MAINTENANCE_UPSIDE_FLOOR) return null;
  return exit(
    "upside_below_maintenance_floor",
    `DCF upside ${fmtPct(h.upside)} is below the ${MAINTENANCE_UPSIDE_FLOOR_PCT}% hold floor`
  );
}

function entryEdgeHalvedCheck(h) {
  const entryUpside = finiteReading(h.thesisPayload.upsidePct);
  if (entryUpside == null || !(entryUpside > 0) || h.upside == null) return null;
  if (!(h.upside < entryUpside * 0.5)) return null;
  return exit(
    "entry_edge_halved",
    `DCF upside ${fmtPct(h.upside)} is under half the entry upside ${fmtPct(entryUpside)}`
  );
}

/** Exit checks in the order their reasons and details are reported. */
const EXIT_CHECKS = Object.freeze([
  stopLossCheck,
  trailingStopCheck,
  takeProfitCheck,
  thesisDcfCheck,
  cashQualityCheck,
  entryBarCheck,
  maintenanceFloorCheck,
  entryEdgeHalvedCheck,
]);

/** Sales that fire because the price rose toward the fair value. A kept winner skips them. */
const VALUATION_PROFIT_CHECKS = new Set([maintenanceFloorCheck, entryEdgeHalvedCheck]);

/**
 * @param {object} holding normalized holding readings (see holdingHealth.js)
 * @returns {{ reasons: string[], details: string[], skipped: string[] }} `skipped`: sale reasons
 *   that applied but were passed over to let a winner run
 */
export function collectExitSignals(holding) {
  const reasons = [];
  const details = [];
  const skipped = [];
  for (const check of EXIT_CHECKS) {
    const hit = check(holding);
    if (!hit) continue;
    if (holding.winner?.keepsWinner && VALUATION_PROFIT_CHECKS.has(check)) {
      skipped.push(hit.reason);
      continue;
    }
    reasons.push(hit.reason);
    details.push(hit.detail);
  }
  return { reasons, details, skipped };
}
