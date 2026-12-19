/** Recognize, normalize and resolve built-in view ids (legacy alias, short slug or display name). */
import {
  STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID,
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
} from './viewIds.js';
import {
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
  STOCK_HEATMAP_SYSTEM_VIEW_IDS,
} from './systemViewsRaw.js';

const SYSTEM_VIEW_ID_PREFIX = '__system:stock-heatmap-';
const SYSTEM_VIEW_ID_SUFFIX = '__';

export function isSystemStockHeatmapViewId(viewId) {
  return (
    STOCK_HEATMAP_SYSTEM_VIEW_IDS.includes(viewId) ||
    viewId === STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID
  );
}

export function isDefaultSystemStockHeatmapViewId(viewId) {
  return (
    viewId === STOCK_HEATMAP_TOP_LOSERS_VIEW_ID ||
    viewId === STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID
  );
}

export function normalizeSystemStockHeatmapViewId(viewId) {
  if (viewId === STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID) {
    return STOCK_HEATMAP_TOP_LOSERS_VIEW_ID;
  }
  return viewId;
}

/**
 * Extract the short slug from a canonical system view id
 * (`"__system:stock-heatmap-top-triage-6m__"` -> `"top-triage-6m"`).
 *
 * @param {string} viewId
 * @returns {string}
 */
export function getSystemStockHeatmapViewSlug(viewId) {
  const normalized = normalizeSystemStockHeatmapViewId(viewId);
  if (typeof normalized !== 'string') return '';
  return normalized.replace(/^__system:stock-heatmap-/, '').replace(/__$/, '');
}

/** Canonical registry id for a candidate id (legacy alias folded), or null. */
function registeredViewId(candidateId) {
  const normalized = normalizeSystemStockHeatmapViewId(candidateId);
  return STOCK_HEATMAP_SYSTEM_VIEWS_RAW[normalized] ? normalized : null;
}

function viewIdByDisplayName(name) {
  const lowerName = name.toLowerCase();
  for (const [id, view] of Object.entries(STOCK_HEATMAP_SYSTEM_VIEWS_RAW)) {
    if (
      typeof view?.name === 'string' &&
      view.name.toLowerCase() === lowerName
    ) {
      return id;
    }
  }
  return null;
}

/**
 * Resolve a canonical system view id from a canonical id, short slug (`"top-triage-6m"`,
 * `"ex-us-banks"`, `"defiant-losers"`, `"allied-uranium"`), or display name (`"Top Triage 6m"`).
 * Returns `null` when not a system view.
 *
 * @param {string} viewIdOrSlug
 * @returns {string | null}
 */
export function resolveSystemStockHeatmapViewId(viewIdOrSlug) {
  if (typeof viewIdOrSlug !== 'string' || !viewIdOrSlug.trim()) {
    return null;
  }
  const trimmed = viewIdOrSlug.trim();
  return (
    registeredViewId(trimmed) ??
    registeredViewId(
      `${SYSTEM_VIEW_ID_PREFIX}${trimmed.toLowerCase()}${SYSTEM_VIEW_ID_SUFFIX}`,
    ) ??
    viewIdByDisplayName(trimmed)
  );
}
