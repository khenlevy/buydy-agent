// Ranks one metric's `{ symbol, value }` peer list into a symbol -> percentile Map.
import { capItemsByIQR } from '@buydy/iso-js';
import {
  DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE,
  DEFAULT_PERCENTILE_MIN_UNIQUE_VALUES,
  getPercentileMinSampleSize,
  getPercentileMinUniqueValues,
} from '../percentileRules.js';
import { logPeDebug } from './peDebug.js';
import { percentileRanker } from './percentileRank.js';

const noop = () => {};

function isRankableItem(item) {
  return (
    item && typeof item.value === 'number' && !isNaN(item.value) && item.symbol
  );
}

/**
 * False (with a skip log) when `actual < required`.
 *
 * @param {{ actual: number, required: number, label: string, peLabel: string }} gate
 * @param {Function|null} log
 * @param {string|null} metricName
 */
function passesSampleGate(
  { actual, required, label, peLabel },
  log,
  metricName,
) {
  if (!(actual < required)) return true;
  if (log && metricName) {
    log(
      `   ⚠️  ${metricName}: Insufficient ${label} (${actual} < ${required}) - skipping percentile calculation for accuracy`,
    );
  }
  logPeDebug(
    log,
    metricName,
    () =>
      `   🔍 [PE] computePercentiles: SKIP ${peLabel} (${actual} < ${required})`,
  );
  return false;
}

function capOutliers(items, log, metricName) {
  const capped = capItemsByIQR(items);
  const cappedCount = capped.filter((item) => item.wasCapped).length;
  if (cappedCount > 0 && log && metricName) {
    log(`   📊 ${metricName}: Capped ${cappedCount} outliers using IQR method`);
  }
  return capped;
}

function validatePercentile(percentile, symbol, metricName, log) {
  if (percentile === null || percentile === undefined) return null;

  if (!Number.isFinite(percentile)) {
    log(
      `   ⚠️  Invalid percentile for ${symbol}.${metricName}: ${percentile} (not finite)`,
    );
    return null;
  }

  if (percentile < 0 || percentile > 1) {
    log(
      `   ⚠️  Out-of-range percentile for ${symbol}.${metricName}: ${percentile}, clamping to [0, 1]`,
    );
    return Math.max(0, Math.min(1, percentile));
  }

  return percentile;
}

function rankItems(items, log, metricName) {
  const sortedValues = items.map((item) => item.value).sort((a, b) => a - b);
  const rank = percentileRanker(sortedValues);
  const result = new Map();
  items.forEach((item) => {
    const percentile = rank(item.value);
    if (percentile === null) return;
    const validated = validatePercentile(
      percentile,
      item.symbol,
      metricName || 'unknown',
      log || noop,
    );
    if (validated !== null) result.set(item.symbol, validated);
  });
  return result;
}

/**
 * @param {Array<{symbol: string, value: number}>} values
 * @param {{ minSampleSize?: number, minUniqueValues?: number, capOutliers?: boolean, log?: Function|null, metricName?: string|null }} [options]
 * @returns {Map<string, number>}
 */
export function computePercentiles(values, options = {}) {
  const {
    minSampleSize: minSampleSizeOpt = DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE,
    minUniqueValues = DEFAULT_PERCENTILE_MIN_UNIQUE_VALUES,
    capOutliers: shouldCapOutliers = true,
    log = null,
    metricName = null,
  } = options;

  if (!Array.isArray(values) || values.length === 0) return new Map();
  const validItems = values.filter(isRankableItem);
  if (validItems.length === 0) return new Map();

  const sampleGate = {
    actual: validItems.length,
    required: getPercentileMinSampleSize(metricName, minSampleSizeOpt),
    label: 'sample size',
    peLabel: 'minSampleSize',
  };
  if (!passesSampleGate(sampleGate, log, metricName)) return new Map();

  const uniqueGate = {
    actual: new Set(validItems.map((item) => item.value)).size,
    required: getPercentileMinUniqueValues(metricName, minUniqueValues),
    label: 'unique values',
    peLabel: 'uniqueValueCount',
  };
  if (!passesSampleGate(uniqueGate, log, metricName)) return new Map();

  const rankable =
    shouldCapOutliers && validItems.length >= 4
      ? capOutliers(validItems, log, metricName)
      : validItems;
  const result = rankItems(rankable, log, metricName);

  logPeDebug(
    log,
    metricName,
    () =>
      `   🔍 [PE] computePercentiles: OK - computed for ${result.size}/${rankable.length} companies`,
  );
  return result;
}
