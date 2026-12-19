// Percentiles for every metric in one peer group, keyed symbol -> metric -> percentile.
import { shouldSkipPercentileMetricForGroup } from '../percentileRules.js';
import { assignPercentiles } from './assignPercentiles.js';

/**
 * @param {string} groupKey
 * @param {Array} items
 * @param {string[]} metricsList
 * @param {Function} log
 * @param {{ minSampleSize?: number }} [options]
 * @returns {Record<string, Record<string, number>>}
 */
export function computePercentilesForGroup(
  groupKey,
  items,
  metricsList,
  log,
  options = {},
) {
  log(`📊 Computing percentiles for ${groupKey} (${items.length} companies)`);

  const metricsToCompute = metricsList.filter((metric) => {
    if (!shouldSkipPercentileMetricForGroup(metric, groupKey)) return true;
    log(
      `   ℹ️  Skipping PriceToEarningsCurrent for ${groupKey} (sector where P/E is not meaningful)`,
    );
    return false;
  });

  const results = {};
  metricsToCompute.forEach((metric) => {
    assignPercentiles(items, metric, log, options).forEach(
      (percentile, symbol) => {
        results[symbol] ??= {};
        results[symbol][metric] = percentile;
      },
    );
  });

  log(
    `   ✅ Computed percentiles for ${Object.keys(results).length} companies in ${groupKey}`,
  );
  return results;
}
