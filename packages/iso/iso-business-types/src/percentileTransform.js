/**
 * Single source for "lower is better" percentile inversion (ranking, CSV export, email).
 * Categories must match `category` on metrics in metrics.json.
 */

export const PERCENTILE_INVERT_CATEGORIES = new Set([
  'debt',
  'leverage',
  'priceToEarnings',
  'cost',
  'periodLowGap',
]);

/**
 * Stock metrics whose stored sector/industry rank has no single direction. The global
 * percentile jobs store the raw rank (1 = highest value); the exchange cohort pass in
 * `syncIndustryPercentiles` overwrites the same field with a directional rank (1 = lowest
 * value) wherever its exchange group is large enough. Comparing two stored ranks of these
 * ids can compare opposite scales, so a duel must not score them until one convention wins.
 */
export const MIXED_DIRECTION_RANK_IDS = Object.freeze([
  'EvToEbitdaCurrent',
  'MultipleCompression1Y',
  'PriceChange6M',
  'PriceChange1Y',
  'PriceChange10D',
  'Shock1WAtr',
  'DistFrom52wHigh',
]);

/**
 * @param {string|undefined|null} category
 * @returns {boolean}
 */
export function shouldInvertPercentileCategory(category) {
  return (
    typeof category === 'string' && PERCENTILE_INVERT_CATEGORIES.has(category)
  );
}

/**
 * Transform stored peer percentile (0–1) for display/scoring when lower raw values are better.
 * @param {string} metricKey - API metric key (e.g. DebtToEquityCurrent)
 * @param {number|null|undefined} percentile - Stored percentile rank
 * @param {Record<string, { category?: string }|undefined>|null|undefined} metricsMapByType - Same shape as getMetricsMapByType(), or a subset (e.g. from availableMetrics keyed by `key`)
 * @returns {number|null}
 */
export function transformPercentileForRanking(
  metricKey,
  percentile,
  metricsMapByType,
) {
  if (
    percentile === null ||
    percentile === undefined ||
    Number.isNaN(percentile)
  ) {
    return null;
  }

  const meta = metricsMapByType?.[metricKey];
  if (meta && shouldInvertPercentileCategory(meta.category)) {
    return Math.max(0, Math.min(1, 1 - percentile));
  }

  return percentile;
}

/**
 * Directional score (0–1, higher = stronger vs peers) from a stored rank and a metric's
 * `lowerIsBetter` flag (ETF metric defs carry the flag; stocks use the category above).
 * @param {number|null|undefined} stored
 * @param {boolean} lowerIsBetter
 * @returns {number|null}
 */
export function invertPercentileWhenLowerIsBetter(stored, lowerIsBetter) {
  if (stored === null || stored === undefined || Number.isNaN(stored))
    return null;
  if (!lowerIsBetter) return stored;
  return Math.max(0, Math.min(1, 1 - stored));
}
