// Percentiles for one metric across a peer group of `{ symbol, metrics }` items.
import {
  DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE,
  getPercentileMinSampleSize,
  shouldCapPercentileOutliers,
} from '../percentileRules.js';
import { computePercentiles } from './computePercentiles.js';
import { logPeDebug } from './peDebug.js';
import { collectPeerValues } from './peerValues.js';

function logNoValues(items, metricName, log) {
  log(`   ⚠️  No valid values found for ${metricName}`);
  logPeDebug(log, metricName, () => {
    const withMetrics = items.filter(
      (i) => i.metrics && typeof i.metrics === 'object',
    ).length;
    return `   🔍 [PE] assignPercentiles: 0 P/E values from ${items.length} items (${withMetrics} with metrics) - companies lack PriceToEarningsCurrent raw`;
  });
}

function logNoPercentiles(valueCount, minSampleSize, metricName, log) {
  log(
    `   ⚠️  ${metricName}: Insufficient sample size (${valueCount} < ${minSampleSize}) for meaningful percentiles`,
  );
  logPeDebug(
    log,
    metricName,
    () =>
      `   🔍 [PE] assignPercentiles: ${valueCount} had P/E but computePercentiles returned empty (minSampleSize=${minSampleSize} or uniqueValues<2)`,
  );
}

/**
 * @param {Array} items
 * @param {string} metricName
 * @param {Function} log
 * @param {{ minSampleSize?: number }} [options]
 * @returns {Map<string, number>}
 */
export function assignPercentiles(items, metricName, log, options = {}) {
  const values = collectPeerValues(items, metricName);
  if (values.length === 0) {
    logNoValues(items, metricName, log);
    return new Map();
  }

  const baseMinSampleSize =
    options?.minSampleSize ?? DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE;
  const percentiles = computePercentiles(values, {
    minSampleSize: baseMinSampleSize,
    capOutliers: shouldCapPercentileOutliers(metricName),
    log,
    metricName,
  });

  if (percentiles.size === 0) {
    const effectiveMinSample = getPercentileMinSampleSize(
      metricName,
      baseMinSampleSize,
    );
    logNoPercentiles(values.length, effectiveMinSample, metricName, log);
    return new Map();
  }

  log(
    `   📈 ${metricName}: ${values.length} valid values, ${percentiles.size} percentiles computed`,
  );
  return percentiles;
}
