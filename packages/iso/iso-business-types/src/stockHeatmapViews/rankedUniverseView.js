/** Build a view that ranks one universe (country or industry set) on the checked Mexico columns. */
import {
  STOCK_HEATMAP_MEXICO_COLUMNS,
  STOCK_HEATMAP_MEXICO_SORTS,
} from './viewColumns.js';
import {
  STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
} from './viewFilters.js';

/**
 * @param {{ name: string, groupBy: 'sector'|'industry', industries: readonly string[]|null, includeCountryIsos: readonly string[] }} scope
 */
export function buildRankedUniverseView({
  name,
  groupBy,
  industries,
  includeCountryIsos,
}) {
  return Object.freeze({
    name,
    columns: STOCK_HEATMAP_MEXICO_COLUMNS,
    hiddenFetchMetrics: [],
    groupBy,
    sectors: null,
    industries,
    priceRangeFilters: STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: [],
    excludeListingExchanges: [],
    includeCountryIsos,
    excludeCountryIsos: [],
    includeNameKeywords: [],
    excludeNameKeywords: [],
    industryOrNameKeywords: false,
    dedupeByIsin: true,
    hideIncompleteRows: true,
    formulaMethod: 'weighted',
    autoRank: true,
    rankWithinView: true,
    sorts: STOCK_HEATMAP_MEXICO_SORTS,
  });
}
