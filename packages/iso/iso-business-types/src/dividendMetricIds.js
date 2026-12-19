import { getDividendMetrics } from './metrics.js';

function buildDividendMetricIdSets() {
  /** @type {Set<string>} */
  const yieldIds = new Set();
  /** @type {Set<string>} */
  const growthIds = new Set();

  for (const metric of getDividendMetrics()) {
    const id = metric.id;
    if (id.startsWith('DividendYield')) {
      yieldIds.add(id);
    } else if (id.startsWith('DividendGrowth')) {
      growthIds.add(id);
    }
  }

  return { yieldIds, growthIds };
}

const { yieldIds, growthIds } = buildDividendMetricIdSets();

/** Metric ids from metrics.json where id starts with DividendYield. */
export const DIVIDEND_YIELD_METRIC_IDS = Object.freeze(yieldIds);

/** Metric ids from metrics.json where id starts with DividendGrowth. */
export const DIVIDEND_GROWTH_METRIC_IDS = Object.freeze(growthIds);

/**
 * @param {string} metricId
 */
export function isDividendYieldMetricId(metricId) {
  return DIVIDEND_YIELD_METRIC_IDS.has(metricId);
}

/**
 * @param {string} metricId
 */
export function isDividendGrowthMetricId(metricId) {
  return DIVIDEND_GROWTH_METRIC_IDS.has(metricId);
}
