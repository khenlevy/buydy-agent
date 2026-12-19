import { getMetrics } from './metrics.js';

/**
 * Stock Min Gap metrics. Optional for heatmap completeness; scored in Top Triage
 * (nulls skipped and weights renormalized).
 */
export const STOCK_PERIOD_LOW_GAP_METRIC_IDS = Object.freeze(
  getMetrics()
    .filter(
      (metric) =>
        metric.enabled !== false && metric.category === 'periodLowGap',
    )
    .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
    .map((metric) => metric.id),
);

export const STOCK_PERIOD_LOW_GAP_METRIC_ID_SET = new Set(
  STOCK_PERIOD_LOW_GAP_METRIC_IDS,
);

export function isStockPeriodLowGapMetricId(metricId) {
  return STOCK_PERIOD_LOW_GAP_METRIC_ID_SET.has(metricId);
}
