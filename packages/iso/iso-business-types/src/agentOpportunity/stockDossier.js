/** Build the stock dossier lines the agent reads, in a fixed order. */
import { finiteOrNull } from '@buydy/iso-js';
import {
  VERDICT,
  cashRatioVerdict,
  dcfQualityVerdict,
  dcfUpsideVerdict,
  observedVerdict,
} from './buyBarRules.js';
import { dossierLine, plainDossierLine } from './dossierLine.js';
import { cohortPercentile } from './cohortPercentiles.js';
import { rankedReadings } from './stockReadings.js';

const RANKED_VERDICT = Object.freeze({
  ValuationDCF_Upside: dcfUpsideVerdict,
  ValuationLynch_Upside: observedVerdict,
  CashROECurrent: cashRatioVerdict,
  CfoToNetIncomeCurrent: cashRatioVerdict,
  FCFConversionCurrent: cashRatioVerdict,
});

const SIGNALS_BEFORE_TRAP = Object.freeze(['PriceChange1W', 'SectorBreadth1W']);
const SIGNALS_AFTER_TRAP = Object.freeze([
  'PostBeatPullbackScore',
  'PlungeDislocationScore',
  'QualityAdjustedUpside',
  'LoserDislocationScore',
]);

function signalLine(metrics, id) {
  const value = finiteOrNull(metrics[id]);
  return plainDossierLine(id, value, observedVerdict(value));
}

function trapVerdict(trapValue) {
  if (trapValue === true) return VERDICT.FAIL;
  return trapValue == null ? VERDICT.PENDING : VERDICT.PASS;
}

/**
 * @param {object} metrics
 * @param {ReturnType<import('./stockReadings.js').stockReadings>} readings
 * @param {string} asOf
 * @returns {string[]}
 */
export function buildStockDossierLines(metrics, readings, asOf) {
  return [
    `asOf: ${asOf}`,
    plainDossierLine(
      'valuationDCF.quality',
      readings.quality || null,
      dcfQualityVerdict(readings.quality),
    ),
    ...rankedReadings(readings).map(([id, raw]) =>
      dossierLine(
        id,
        raw,
        cohortPercentile(readings.sectorPct, id),
        cohortPercentile(readings.industryPct, id),
        RANKED_VERDICT[id](raw),
      ),
    ),
    ...SIGNALS_BEFORE_TRAP.map((id) => signalLine(metrics, id)),
    plainDossierLine(
      'EarningsMissTrap',
      metrics.EarningsMissTrap ?? null,
      trapVerdict(metrics.EarningsMissTrap),
    ),
    ...SIGNALS_AFTER_TRAP.map((id) => signalLine(metrics, id)),
  ];
}
