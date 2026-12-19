/** Normalize the stored stock metrics into the readings the buy bar and dossier use. */
import { finiteOrNull } from '@buydy/iso-js';

export const CASH_IDS = Object.freeze([
  'CashROECurrent',
  'CfoToNetIncomeCurrent',
  'FCFConversionCurrent',
]);

function storedCashQuality(metrics) {
  return metrics?.cashQuality && typeof metrics.cashQuality === 'object'
    ? metrics.cashQuality
    : null;
}

/**
 * @param {object} metrics
 * @param {object} sectorPct
 * @param {object} industryPct
 */
export function stockReadings(metrics, sectorPct, industryPct) {
  const stored = storedCashQuality(metrics);
  return {
    quality: String(metrics?.valuationDCF?.quality || '').trim(),
    upside: finiteOrNull(metrics?.valuationDCF?.upsidePct),
    lynch: finiteOrNull(metrics?.valuationLynch?.upsidePct),
    cash: {
      CashROECurrent: finiteOrNull(stored?.cashRoe ?? metrics?.CashROECurrent),
      CfoToNetIncomeCurrent: finiteOrNull(
        stored?.cfoToNetIncome ?? metrics?.CfoToNetIncomeCurrent,
      ),
      FCFConversionCurrent: finiteOrNull(
        stored?.fcfConversion ?? metrics?.FCFConversionCurrent,
      ),
    },
    cashQuality: stored
      ? { ...stored, quality: String(stored.quality || '').toUpperCase() }
      : null,
    sectorPct: sectorPct || {},
    industryPct: industryPct || {},
  };
}

/**
 * Ranked dossier ids in display order with their raw reading.
 * @returns {Array<[string, number|null]>}
 */
export function rankedReadings(readings) {
  return [
    ['ValuationDCF_Upside', readings.upside],
    ['ValuationLynch_Upside', readings.lynch],
    ...CASH_IDS.map((id) => [id, readings.cash[id]]),
  ];
}
