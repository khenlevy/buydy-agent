/** Read sector / industry cohort percentiles for the dossier ids and the duel metrics. */
import { finiteOrNull } from '@buydy/iso-js';

/** Percentile path for each dossier id that has a cohort rank. */
const PERCENTILE_PATH = Object.freeze({
  ValuationDCF_Upside: 'valuationDCF.upsidePct',
  ValuationLynch_Upside: 'valuationLynch.upsidePct',
  CashROECurrent: 'CashROECurrent',
  CfoToNetIncomeCurrent: 'CfoToNetIncomeCurrent',
  FCFConversionCurrent: 'FCFConversionCurrent',
});

const DUEL_PERCENTILE_PATH = Object.freeze({
  ValuationDCF_Upside: 'valuationDCF.upsidePct',
  ValuationLynch_Upside: 'valuationLynch.upsidePct',
  EvToEbitdaCurrent: 'EvToEbitdaCurrent',
  NetDebtToEBITDACurrent: 'NetDebtToEBITDACurrent',
  DebtToEquityCurrent: 'DebtToEquityCurrent',
  PriceToEarningsCurrent: 'PriceToEarningsCurrent',
});

/** Finite cohort percentile of one dossier id, or null. */
export function cohortPercentile(bag, id) {
  const path = PERCENTILE_PATH[id];
  if (!path || !bag) return null;
  return finiteOrNull(bag[path]);
}

/** The six duel percentiles that were actually stored for one cohort level. */
export function duelLevel(bag) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [id, path] of Object.entries(DUEL_PERCENTILE_PATH)) {
    const value = finiteOrNull(bag?.[path]);
    if (value != null) out[id] = value;
  }
  return out;
}

/** Duel ids with no finite percentile at either cohort level. */
export function missingDuelPercentiles(sectorPct, industryPct) {
  return Object.entries(DUEL_PERCENTILE_PATH)
    .filter(
      ([, path]) =>
        finiteOrNull(sectorPct?.[path]) == null &&
        finiteOrNull(industryPct?.[path]) == null,
    )
    .map(([id]) => id);
}
