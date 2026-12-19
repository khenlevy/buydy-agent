// Picks the numeric peer values that may enter one metric's percentile pool.
import { getNestedValueFromDotPath } from '@buydy/iso-js';

/**
 * @param {Object|null|undefined} metrics
 * @param {string} name - flat key or dot path
 */
function getMetricValue(metrics, name) {
  if (!metrics || typeof metrics !== 'object') return undefined;
  if (!name.includes('.')) return metrics[name];
  return getNestedValueFromDotPath(metrics, name);
}

/**
 * Whether a company may enter the peer percentile pool for a valuation metric.
 * LOW/HIGH quality with numeric upside qualifies; N/A is excluded.
 *
 * @param {Object|null|undefined} metrics
 * @param {string} metricName - dbField path (e.g. valuationDCF.upsidePct)
 * @returns {boolean}
 */
export function isEligibleForValuationPercentile(metrics, metricName) {
  if (!metricName.includes('valuation')) return true;

  const value = getMetricValue(metrics, metricName);
  if (value === null || value === undefined) return false;
  if (!Number.isFinite(Number(value))) return false;

  const namespaceMatch = metricName.match(/^(valuation\w+)\./);
  if (!namespaceMatch) return true;

  const quality = getMetricValue(metrics, `${namespaceMatch[1]}.quality`);
  return !(quality === 'N/A' || quality === null || quality === undefined);
}

/**
 * Absolute values beyond `max` are data errors, not peers. First match wins.
 * @type {Array<{ applies: (metricName: string) => boolean, max: number }>}
 */
const MAGNITUDE_LIMITS = [
  {
    applies: (name) =>
      name.includes('Debt') &&
      (name.includes('Ratio') || name.includes('Equity')),
    max: 1000,
  },
  { applies: (name) => name.includes('Debt'), max: 1e12 },
  { applies: (name) => name === 'PriceToEarningsCurrent', max: 1000 },
];

/**
 * @param {string} metricName
 * @param {number} value
 */
function exceedsMagnitudeLimit(metricName, value) {
  const limit = MAGNITUDE_LIMITS.find((rule) => rule.applies(metricName));
  return limit ? Math.abs(value) > limit.max : false;
}

/**
 * `{ symbol, value }` for every item whose metric is finite, eligible and in range.
 *
 * @param {Array<{ symbol: string, metrics?: object }>} items
 * @param {string} metricName
 * @returns {Array<{ symbol: string, value: number }>}
 */
export function collectPeerValues(items, metricName) {
  const values = [];
  items.forEach(({ symbol, metrics }) => {
    const value = getMetricValue(metrics, metricName);
    if (value === null || value === undefined) return;
    const numValue = Number(value);
    if (!Number.isFinite(numValue)) return;
    if (!isEligibleForValuationPercentile(metrics, metricName)) return;
    if (exceedsMagnitudeLimit(metricName, numValue)) return;
    values.push({ symbol, value: numValue });
  });
  return values;
}
