import { DUEL_METRICS } from "./boardDuel.js";
import { finiteReading } from "../shared/numbers.js";

export const TRANCHE_HIGH_PCT = 6;
export const TRANCHE_BASE_PCT = 5;
export const TRANCHE_LOW_PCT = 3.5;

function missingDuelRounds(company, row) {
  const metrics = company?.metrics || {};
  const signs = row?.signs || company?.signs || {};
  let missing = 0;
  for (const id of DUEL_METRICS) {
    const present =
      finiteReading(metrics?.percentiles?.sector?.[id]) != null ||
      finiteReading(metrics?.percentiles?.industry?.[id]) != null ||
      finiteReading(signs[`sector:${id}`]) != null ||
      finiteReading(signs[`industry:${id}`]) != null;
    if (!present) missing += 1;
  }
  return missing;
}

/**
 * 6% for a liquid top-decile or post-beat name with every duel round stored.
 * 3.5% when the case is thin, illiquid, or the filing is unreadable.
 * An explicit firstAddPct caps the result. The built-in 5% default does not.
 *
 * @param {{
 *   archetype?: string,
 *   qualityAdjustedUpside?: number,
 *   missingDuelRounds?: number,
 *   averageDailyDollarVolume20Usd?: number,
 *   filingStatus?: string,
 *   firstAddPct?: number,
 * }} input
 */
export function chooseTranchePct(input = {}) {
  const missing = Number(input.missingDuelRounds) || 0;
  const adv = Number(input.averageDailyDollarVolume20Usd);
  const upside = Number(input.qualityAdjustedUpside);
  const archetype = String(input.archetype || "");
  const filing = String(input.filingStatus || "");
  const low = missing >= 2 || (Number.isFinite(adv) && adv < 2_000_000) || filing === "UNREADABLE";
  const high =
    (archetype === "POST_BEAT_PULLBACK" || (Number.isFinite(upside) && upside >= 0.85)) &&
    missing === 0 &&
    Number.isFinite(adv) &&
    adv >= 10_000_000;
  let chosen = TRANCHE_BASE_PCT;
  if (high) chosen = TRANCHE_HIGH_PCT;
  if (low) chosen = TRANCHE_LOW_PCT;
  const cap = Number(input.firstAddPct);
  if (Number.isFinite(cap) && cap > 0) chosen = Math.min(chosen, cap);
  return chosen;
}

/**
 * @param {object} company
 * @param {object} row
 * @param {object} [riskLimits]
 */
export function tranchePctForBuy(company, row = {}, riskLimits = {}) {
  const metrics = company?.metrics || {};
  const explicit = Object.prototype.hasOwnProperty.call(riskLimits || {}, "firstAddPct")
    ? riskLimits.firstAddPct
    : null;
  return chooseTranchePct({
    archetype: row.archetype || company?.archetype,
    qualityAdjustedUpside: finiteReading(
      metrics.QualityAdjustedUpside ?? row.qualityAdjustedUpside ?? row.signs?.QualityAdjustedUpside
    ),
    missingDuelRounds: missingDuelRounds(company, row),
    averageDailyDollarVolume20Usd: finiteReading(
      metrics.AverageDailyDollarVolume20Usd ?? row.averageDailyDollarVolume20Usd
    ),
    filingStatus:
      row.filingNumbers?.status ||
      row.findings?.filingNumbers?.status ||
      company?.filingNumbers?.status ||
      "",
    firstAddPct: explicit,
  });
}
