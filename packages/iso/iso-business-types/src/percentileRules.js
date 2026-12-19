import { isDividendGrowthMetricId } from './dividendMetricIds.js';
import { isPriceToEarningsFamilyMetricId } from './priceMetricIds.js';
import { shouldInvertPercentileCategory } from './percentileTransform.js';

export const DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE = 10;
export const DEFAULT_PERCENTILE_MIN_UNIQUE_VALUES = 3;

export const SPARSE_PERCENTILE_MIN_SAMPLE_SIZE = 5;
export const SPARSE_PERCENTILE_MIN_UNIQUE_VALUES = 2;

export const PE_SKIP_SECTORS = ['Financials', 'Financial'];

export function isPriceToEarningsFamilyMetric(metricName) {
  return isPriceToEarningsFamilyMetricId(metricName);
}

export function isDividendGrowthMetric(metricName) {
  return isDividendGrowthMetricId(metricName);
}

export function getPercentileMinSampleSize(
  metricName,
  defaultMinSampleSize = DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE,
) {
  if (
    isPriceToEarningsFamilyMetric(metricName) ||
    isDividendGrowthMetric(metricName)
  ) {
    return SPARSE_PERCENTILE_MIN_SAMPLE_SIZE;
  }
  return defaultMinSampleSize;
}

export function getPercentileMinUniqueValues(
  metricName,
  defaultMinUniqueValues = DEFAULT_PERCENTILE_MIN_UNIQUE_VALUES,
) {
  if (
    isPriceToEarningsFamilyMetric(metricName) ||
    isDividendGrowthMetric(metricName)
  ) {
    return SPARSE_PERCENTILE_MIN_UNIQUE_VALUES;
  }
  return defaultMinUniqueValues;
}

export function shouldSkipPercentileMetricForGroup(metricName, groupName) {
  return (
    metricName === 'PriceToEarningsCurrent' &&
    typeof groupName === 'string' &&
    PE_SKIP_SECTORS.includes(groupName)
  );
}

export function shouldCapPercentileOutliers(metricName) {
  if (typeof metricName !== 'string') return false;
  return (
    metricName.includes('Growth') ||
    metricName.includes('Change') ||
    metricName.includes('PriceChange') ||
    metricName.includes('PriceToEarningsChange') ||
    (metricName.includes('Debt') && metricName.includes('Change'))
  );
}

export function getPercentileRuleMetadata(metric, metricKey) {
  const dbField = metric?.dbField || metricKey;
  const category = metric?.category;
  const minSampleSize = getPercentileMinSampleSize(dbField);
  const minUniqueValues = getPercentileMinUniqueValues(dbField);
  const lowerIsBetter = shouldInvertPercentileCategory(category);
  const outlierPolicy = shouldCapPercentileOutliers(dbField)
    ? 'IQR outlier capping before ranking'
    : 'No percentile outlier capping';

  return {
    minSampleSize,
    minUniqueValues,
    lowerIsBetter,
    outlierPolicy,
  };
}
