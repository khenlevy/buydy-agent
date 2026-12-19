import { HEATMAP_PRICE_CHANGE_METRIC_KEYS } from './metricsUtils.js';

/** Map heatmap slider period → PriceChange metric dbField. */
export const HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD = {
  '1W': 'PriceChange1W',
  '1M': 'PriceChange1M',
  '3M': 'PriceChange3M',
  '6M': 'PriceChange6M',
  '1Y': 'PriceChange1Y',
};

/** Full-range bounds — no client/API exclusion when a period uses this band. */
export const HEATMAP_PRICE_RANGE_WHOLE_RANGE = Object.freeze([-100, 100]);

export function isWholeRangePriceFilter(range) {
  if (!Array.isArray(range) || range.length !== 2) return true;
  const [minPct, maxPct] = range;
  return minPct <= -100 && maxPct >= 100;
}

/** Periods whose PriceChange metric is available in the current fetch set. */
export function getActivePriceFilterPeriods(selectedMetrics = []) {
  const selected = new Set(selectedMetrics);
  return Object.entries(HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD)
    .filter(([, metricKey]) => selected.has(metricKey))
    .map(([period]) => period);
}

/**
 * Apply slider ranges for periods whose PriceChange metric is in the fetch set.
 * Periods without a metric are omitted (whole range). Missing slider values default to whole range.
 */
export function buildEffectivePriceRangeFilters(
  selectedMetrics = [],
  priceRangeFilters = {},
  hiddenFetchMetrics = [],
) {
  const metricSet = new Set([...selectedMetrics, ...hiddenFetchMetrics]);
  const effective = {};
  for (const [period, metricKey] of Object.entries(
    HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD,
  )) {
    if (!metricSet.has(metricKey)) continue;
    const range = priceRangeFilters[period] ?? [
      ...HEATMAP_PRICE_RANGE_WHOLE_RANGE,
    ];
    if (isWholeRangePriceFilter(range)) continue;
    effective[period] = range;
  }
  return effective;
}

/**
 * Normalize API price-range filters: fill missing periods with whole range;
 * drop whole-range periods so downstream logic can skip them.
 */
export function normalizePriceRangeFilters(filters = {}) {
  const normalized = {};
  for (const [period] of Object.entries(
    HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD,
  )) {
    const range = filters[period] ?? [...HEATMAP_PRICE_RANGE_WHOLE_RANGE];
    if (isWholeRangePriceFilter(range)) continue;
    normalized[period] = range;
  }
  return normalized;
}

export { HEATMAP_PRICE_CHANGE_METRIC_KEYS };
