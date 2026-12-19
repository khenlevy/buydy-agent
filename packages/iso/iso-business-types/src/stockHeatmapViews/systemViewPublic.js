/** Build the public (API) shape of one built-in stock heatmap view. */
import {
  STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  buildStockHeatmapFetchMetrics,
} from '../stockHeatmapEligibility.js';
import { STOCK_HEATMAP_SYSTEM_VIEWS_RAW } from './systemViewsRaw.js';
import {
  isDefaultSystemStockHeatmapViewId,
  normalizeSystemStockHeatmapViewId,
} from './systemViewIdResolution.js';
import { normalizeStockHeatmapViewPayload } from './viewPayload.js';

/** Hidden fetch fields of a view (its own plus the always-fetched price metrics), minus visible columns. */
function publicHiddenFetchMetrics(raw) {
  const hiddenFetchMetrics = [
    ...(raw.hiddenFetchMetrics ?? []),
    ...STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  ];
  return buildStockHeatmapFetchMetrics([], hiddenFetchMetrics).filter(
    (key) => !raw.columns.includes(key),
  );
}

export function buildStockHeatmapSystemViewPublic(viewId) {
  const normalizedId = normalizeSystemStockHeatmapViewId(viewId);
  const raw = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[normalizedId];
  if (!raw) {
    throw new Error(`Unknown system stock heatmap view: ${viewId}`);
  }

  return {
    id: normalizedId,
    isSystem: true,
    isDefault: isDefaultSystemStockHeatmapViewId(normalizedId),
    screen: 'stock-heatmap',
    name: raw.name,
    ...normalizeStockHeatmapViewPayload(raw),
    hiddenFetchMetrics: publicHiddenFetchMetrics(raw),
    autoRank: raw.autoRank === true,
    createdAt: null,
    updatedAt: null,
  };
}
