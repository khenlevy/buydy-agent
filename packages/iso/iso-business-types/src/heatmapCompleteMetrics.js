/**
 * Heatmap fetch vs completeness — generic API subset validation.
 * Product roles (which columns are required) live in stockHeatmapMetricPlan.js.
 *
 * - `metrics` param: full fetch set (visible + hidden price fields for filters)
 * - `completeMetrics` param: required-complete subset when onlyComplete=true
 */

import { resolveStockHeatmapMetricPlan } from './stockHeatmapMetricPlan.js';

/**
 * Server-side: resolve which metric keys require raw + percentile for onlyComplete.
 * completeMetrics must be a subset of the fetch metrics list.
 *
 * @param {string[]} metricsArray fetch set from request
 * @param {string[]} completeMetricsArray visible columns from request (may be empty)
 * @param {boolean} showOnlyComplete
 */
export function resolveHeatmapApiCompleteMetrics(
  metricsArray,
  completeMetricsArray,
  showOnlyComplete,
) {
  if (!showOnlyComplete) return [];

  const fetchSet = new Set(metricsArray);
  const requested =
    completeMetricsArray.length > 0 ? completeMetricsArray : metricsArray;

  return requested.filter((key) => fetchSet.has(key));
}

/**
 * Client-side: required-complete columns when onlyComplete is on.
 * Uses the shared metric plan (system-view roles, then column-signature fallback).
 *
 * @param {string[]} visibleMetrics
 * @param {boolean} onlyComplete
 * @param {{ viewId?: string }} [options]
 */
export function resolveStockHeatmapCompleteMetrics(
  visibleMetrics = [],
  onlyComplete = false,
  options = {},
) {
  return resolveStockHeatmapMetricPlan({
    viewId: options.viewId,
    columns: visibleMetrics,
    onlyComplete,
  }).complete;
}
