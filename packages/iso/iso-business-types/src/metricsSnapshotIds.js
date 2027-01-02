/**
 * Metric paths the daily snapshot (scanner job syncMetricsSnapshots) keeps per stock and day:
 * every composite input plus the trading agent's slate sign ids (se-agent slateSignIds.js; its
 * test checks that every sign id is in here) and the agent's rotation and liquidity readings.
 * Paths are `metrics.*` paths; the agent's `ValuationDCF_Upside` is `valuationDCF.upsidePct`.
 */
import { compositeRankPaths } from './compositeScore.js';

/** Agent sign ids whose stored path differs from the id. */
export const SIGN_ID_TO_METRIC_PATH = Object.freeze({
  ValuationDCF_Upside: 'valuationDCF.upsidePct',
  ValuationLynch_Upside: 'valuationLynch.upsidePct',
});

/** The stored `metrics.*` path of an agent sign id. */
export function metricPathOfSignId(id) {
  return SIGN_ID_TO_METRIC_PATH[id] ?? id;
}

const AGENT_PATHS = Object.freeze([
  'EBITDACurrent',
  'CfoToNetIncomeCurrent',
  'FCFConversionCurrent',
  'DividendYieldCurrent',
  'PriceChange1M',
  'PriceChange3M',
  'PriceChange1W',
  'QualityAdjustedUpside',
]);

/**
 * Analyst estimate revisions (scanner calculators/estimateRevisions.js) and insider open-market
 * trading (calculators/insiderTrading.js): not in any score yet, stored from the first day so
 * the next rank-model training can read their history.
 */
const ESTIMATE_PATHS = Object.freeze([
  'EpsEstimateRevision30D',
  'EpsEstimateRevision90D',
  'EpsRevisionBreadth30D',
  'InsiderNetBuyRatio180D',
]);

/** Raw values only: no peer rank is meaningful or stored for these. */
export const SNAPSHOT_VALUE_ONLY_PATHS = Object.freeze([
  'AverageDailyDollarVolume20Usd',
]);

function buildRankedPaths() {
  const composite = compositeRankPaths();
  return Object.freeze([
    ...new Set([
      ...composite.industry,
      ...composite.universe,
      ...AGENT_PATHS,
      ...ESTIMATE_PATHS,
    ]),
  ]);
}

/** Paths stored with their raw value and their sector and industry ranks. */
export const SNAPSHOT_RANKED_PATHS = buildRankedPaths();

/** Paths ranked across the whole stock universe by the snapshot job itself. */
export const SNAPSHOT_UNIVERSE_PATHS = Object.freeze([
  ...compositeRankPaths().universe,
]);
