/** One built-in heatmap view per tracked country market, keyed by its slug view id. */
import { STOCK_HEATMAP_COUNTRY_MARKETS } from './countryLists.js';
import { buildRankedUniverseView } from './rankedUniverseView.js';

export function stockHeatmapCountrySlug(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function stockHeatmapCountryViewId(name) {
  return `__system:stock-heatmap-${stockHeatmapCountrySlug(name)}__`;
}

function buildCountryHeatmapView(market) {
  return buildRankedUniverseView({
    name: market.name,
    groupBy: 'sector',
    industries: null,
    includeCountryIsos: Object.freeze([market.iso]),
  });
}

export const STOCK_HEATMAP_COUNTRY_VIEWS = Object.freeze(
  Object.fromEntries(
    STOCK_HEATMAP_COUNTRY_MARKETS.map((market) => [
      stockHeatmapCountryViewId(market.name),
      buildCountryHeatmapView(market),
    ]),
  ),
);

export const STOCK_HEATMAP_COUNTRY_VIEW_IDS = Object.freeze(
  Object.keys(STOCK_HEATMAP_COUNTRY_VIEWS),
);

export function isStockHeatmapCountryViewId(viewId) {
  return STOCK_HEATMAP_COUNTRY_VIEW_IDS.includes(viewId);
}
