/** Failed / pending buy-bar checks and eligibility for one stock. */
import {
  VERDICT,
  cashRatioVerdict,
  dcfQualityVerdict,
  dcfUpsideVerdict,
} from './buyBarRules.js';
import { CASH_IDS, rankedReadings } from './stockReadings.js';
import { cohortPercentile } from './cohortPercentiles.js';

function pushByVerdict(verdict, check, failedChecks, pendingChecks) {
  if (verdict === VERDICT.PENDING) pendingChecks.push(check);
  else if (verdict === VERDICT.FAIL) failedChecks.push(check);
}

/** CASH_QUALITY_NA / CASH_QUALITY_LOW, or null when stored quality and every ratio pass. */
function cashQualityFailure(cashQuality, cashVerdicts) {
  const quality = cashQuality?.quality;
  if (!quality || quality === 'N/A') return 'CASH_QUALITY_NA';
  if (quality === 'LOW' || cashVerdicts.includes(VERDICT.FAIL)) {
    return 'CASH_QUALITY_LOW';
  }
  if (quality !== 'HIGH' || cashVerdicts.some((v) => v !== VERDICT.PASS)) {
    return 'CASH_QUALITY_NA';
  }
  return null;
}

/** sector:/industry: pending entries for each ranked reading with no cohort percentile. */
function pendingCohortChecks(readings) {
  const pending = [];
  for (const [id, raw] of rankedReadings(readings)) {
    if (raw == null) continue;
    if (cohortPercentile(readings.sectorPct, id) == null) {
      pending.push(`sector:${id}`);
    }
    if (cohortPercentile(readings.industryPct, id) == null) {
      pending.push(`industry:${id}`);
    }
  }
  return pending;
}

/**
 * A null buy-bar number or an earnings-miss trap stays ineligible.
 * @param {ReturnType<import('./stockReadings.js').stockReadings>} readings
 * @param {boolean} trap
 */
export function stockBuyBarChecks(readings, trap) {
  const failedChecks = [];
  const pendingChecks = [];
  const qualityVerdict = dcfQualityVerdict(readings.quality);
  const upsideVerdict = dcfUpsideVerdict(readings.upside);
  pushByVerdict(qualityVerdict, 'dcf_quality', failedChecks, pendingChecks);
  pushByVerdict(
    upsideVerdict,
    'ValuationDCF_Upside',
    failedChecks,
    pendingChecks,
  );

  const cashVerdicts = CASH_IDS.map((id) =>
    cashRatioVerdict(readings.cash[id]),
  );
  const cashFailure = cashQualityFailure(readings.cashQuality, cashVerdicts);
  if (cashFailure) failedChecks.push(cashFailure);
  if (trap) failedChecks.push('EarningsMissTrap');
  pendingChecks.push(...pendingCohortChecks(readings));

  const barNumbersPresent =
    qualityVerdict === VERDICT.PASS &&
    upsideVerdict === VERDICT.PASS &&
    cashFailure === null;
  return {
    failedChecks,
    pendingChecks,
    buyBarEligible: barNumbersPresent && !trap,
  };
}
