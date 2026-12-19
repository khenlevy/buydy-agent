import { transformPercentileForRanking } from './percentileTransform.js';
import { clamp, geometricMean, getNestedValue } from '@buydy/iso-js';

/**
 * Read percentile values for metric keys (supports nested dbField paths).
 * @returns {Record<string, number|null>}
 */
export function extractFlatMetricPercentiles(
  percentiles,
  metrics,
  metricsMeta,
) {
  const values = {};
  for (const metricKey of metrics) {
    const dbField = metricsMeta[metricKey]?.dbField || metricKey;
    const v = getNestedValue(percentiles, dbField.split('.'));
    values[metricKey] = v != null && !Number.isNaN(v) ? v : null;
  }
  return values;
}

/** Flat metric-key map for raw values (supports nested dbField paths). */
export function extractFlatMetricRawValues(rawMetrics, metrics, metricsMeta) {
  const values = {};
  for (const metricKey of metrics) {
    const dbField = metricsMeta[metricKey]?.dbField || metricKey;
    const v = getNestedValue(rawMetrics || {}, dbField.split('.'));
    values[metricKey] =
      v != null && v !== '' && !Number.isNaN(Number(v)) ? v : null;
  }
  return values;
}

/** True when every metric has a numeric stored percentile. */
export function hasAllMetricPercentiles(percentiles, metrics, metricsMeta) {
  for (const metricKey of metrics) {
    const dbField = metricsMeta[metricKey]?.dbField || metricKey;
    const v = getNestedValue(percentiles, dbField.split('.'));
    if (v == null || Number.isNaN(v)) return false;
  }
  return true;
}

/**
 * Weighted average of transformed peer percentiles (0–1).
 * @param {{ percentiles: Record<string, unknown> }} company
 * @param {string[]} metrics
 * @param {Record<string, number>} [weights]
 * @param {Record<string, { dbField?: string, category?: string }>} metricsMeta
 */
export function calculateWeightedRank(
  company,
  metrics,
  weights = {},
  metricsMeta,
) {
  let totalWeight = 0;
  let weightedSum = 0;

  for (const metricKey of metrics) {
    const dbField = metricsMeta[metricKey]?.dbField || metricKey;
    const percentileValue = getNestedValue(
      company.percentiles,
      dbField.split('.'),
    );

    const percentile = transformPercentileForRanking(
      metricKey,
      percentileValue,
      metricsMeta,
    );

    const weight = weights[metricKey] ?? 1;

    if (percentile != null && !Number.isNaN(percentile)) {
      weightedSum += percentile * weight;
      totalWeight += weight;
    }
  }

  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

/**
 * Geometric mean of transformed percentiles; missing/null → 0 penalty.
 */
export function calculateGeometricMeanRank(
  company,
  metrics,
  _weights = {},
  metricsMeta,
) {
  if (!metrics?.length) {
    return 0;
  }

  const percentileValues = [];

  for (const metricKey of metrics) {
    const dbField = metricsMeta[metricKey]?.dbField || metricKey;
    const percentileValue = getNestedValue(
      company.percentiles,
      dbField.split('.'),
    );

    const percentile = transformPercentileForRanking(
      metricKey,
      percentileValue,
      metricsMeta,
    );

    let valueToUse = 0;

    if (
      percentile != null &&
      !Number.isNaN(percentile) &&
      Number.isFinite(percentile)
    ) {
      valueToUse = clamp(percentile, 0, 1);
    }

    percentileValues.push(valueToUse);
  }

  if (percentileValues.some((v) => v === 0)) {
    return 0;
  }

  return clamp(geometricMean(percentileValues, 0), 0, 1);
}
