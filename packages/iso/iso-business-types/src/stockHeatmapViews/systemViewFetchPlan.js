/** Resolve the API fetch plan (fetch / complete / scored / hidden metrics) for a built-in view. */
import { metricsSignature } from '../stockHeatmapEligibility.js';
import { resolveStockHeatmapMetricPlan } from '../stockHeatmapMetricPlan.js';
import {
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
  STOCK_HEATMAP_SYSTEM_VIEW_IDS,
} from './systemViewsRaw.js';
import {
  isSystemStockHeatmapViewId,
  normalizeSystemStockHeatmapViewId,
} from './systemViewIdResolution.js';

function hasColumns(visibleColumns) {
  return Array.isArray(visibleColumns) && visibleColumns.length > 0;
}

/** Fetch plan for one registered view id and its raw definition. */
function systemViewFetchPlan(viewId, raw) {
  const plan = resolveStockHeatmapMetricPlan({
    viewId,
    columns: raw.columns,
    hiddenFetchMetrics: raw.hiddenFetchMetrics,
    onlyComplete: true,
  });
  return {
    viewId: plan.viewId || viewId,
    fetchMetrics: plan.fetch,
    completeMetrics: plan.complete,
    scoredMetrics: plan.scored,
    hiddenFetchMetrics: plan.fetch.filter((key) => !raw.columns.includes(key)),
  };
}

/** First built-in view whose column set matches the visible columns, or null. */
function fetchPlanByColumns(visibleColumns) {
  const signature = metricsSignature(visibleColumns);
  const viewId = STOCK_HEATMAP_SYSTEM_VIEW_IDS.find(
    (candidateId) =>
      metricsSignature(STOCK_HEATMAP_SYSTEM_VIEWS_RAW[candidateId].columns) ===
      signature,
  );
  if (!viewId) return null;
  return systemViewFetchPlan(viewId, STOCK_HEATMAP_SYSTEM_VIEWS_RAW[viewId]);
}

/**
 * Resolve API fetch metrics + hidden price-filter fields for a built-in view
 * from viewId or visible column set (returns null for custom/user views).
 */
export function getStockHeatmapSystemViewFetchPlan(
  visibleColumns = [],
  viewId = null,
) {
  if (viewId && isSystemStockHeatmapViewId(viewId)) {
    const normalizedId = normalizeSystemStockHeatmapViewId(viewId);
    const raw = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[normalizedId];
    return raw ? systemViewFetchPlan(normalizedId, raw) : null;
  }
  if (!hasColumns(visibleColumns)) return null;
  return fetchPlanByColumns(visibleColumns);
}
