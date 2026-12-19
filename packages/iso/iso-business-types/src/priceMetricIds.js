/**
 * Price-change and P/E metric ids — derived from metrics.json (single source of truth).
 */

import { getMetrics } from './metrics.js';

/**
 * @param {{ priority?: number }} a
 * @param {{ priority?: number }} b
 */
function byPriority(a, b) {
  return (a.priority ?? 999) - (b.priority ?? 999);
}

function buildPriceMetricCatalog() {
  const enabled = getMetrics().filter((metric) => metric.enabled !== false);

  const priceChange = enabled
    .filter((metric) => metric.id.startsWith('PriceChange'))
    .sort(byPriority);
  const priceToEarnings = enabled
    .filter((metric) => metric.id.startsWith('PriceToEarnings'))
    .sort(byPriority);
  const priceToEarningsChange = enabled
    .filter((metric) => metric.id.startsWith('PriceToEarningsChange'))
    .sort(byPriority);
  const oneYearHorizon = enabled
    .filter(
      (metric) =>
        metric.id.endsWith('1Y') &&
        (metric.id.startsWith('PriceChange') ||
          metric.id.startsWith('PriceToEarningsChange')),
    )
    .sort(byPriority);

  return {
    priceChangeIds: priceChange.map((metric) => metric.id),
    priceToEarningsIds: priceToEarnings.map((metric) => metric.id),
    priceToEarningsChangeIds: priceToEarningsChange.map((metric) => metric.id),
    oneYearHorizonIds: oneYearHorizon.map((metric) => metric.id),
  };
}

const catalog = buildPriceMetricCatalog();

/** All enabled PriceChange* metric ids (1W–1Y), priority order. */
export const PERFORMANCE_PRICE_CHANGE_METRIC_IDS = Object.freeze(
  catalog.priceChangeIds,
);

/** All enabled PriceToEarnings* metric ids (current + change horizons). */
export const PRICE_TO_EARNINGS_METRIC_IDS = Object.freeze(
  catalog.priceToEarningsIds,
);

/** Enabled PriceToEarningsChange* metric ids only. */
export const PRICE_TO_EARNINGS_CHANGE_METRIC_IDS = Object.freeze(
  catalog.priceToEarningsChangeIds,
);

/** 1Y price + P/E change horizons (backfill / heatmap hidden fetch). */
export const STOCK_PERFORMANCE_1Y_METRIC_IDS = Object.freeze(
  catalog.oneYearHorizonIds,
);

export const PRICE_CHANGE_1Y_METRIC_ID =
  catalog.priceChangeIds.find((id) => id.endsWith('1Y')) ?? 'PriceChange1Y';

export const PRICE_TO_EARNINGS_CHANGE_1Y_METRIC_ID =
  catalog.priceToEarningsChangeIds.find((id) => id.endsWith('1Y')) ??
  'PriceToEarningsChange1Y';

export const PERFORMANCE_PRICE_CHANGE_METRIC_ID_SET = new Set(
  catalog.priceChangeIds,
);

export const PRICE_TO_EARNINGS_METRIC_ID_SET = new Set(
  catalog.priceToEarningsIds,
);

/**
 * @param {string} metricId
 */
export function isPerformancePriceChangeMetricId(metricId) {
  return PERFORMANCE_PRICE_CHANGE_METRIC_ID_SET.has(metricId);
}

/**
 * @param {string} metricId
 */
export function isPriceToEarningsMetricId(metricId) {
  return PRICE_TO_EARNINGS_METRIC_ID_SET.has(metricId);
}

/**
 * @param {string} metricId
 */
export function isPriceToEarningsFamilyMetricId(metricId) {
  return typeof metricId === 'string' && metricId.startsWith('PriceToEarnings');
}
