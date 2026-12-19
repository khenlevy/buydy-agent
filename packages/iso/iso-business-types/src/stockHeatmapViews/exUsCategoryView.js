/** Build the ex-US and allied category views (sector, industry or name-keyword scope on a soft 1Y selloff). */
import { buildStockHeatmapOpportunityWeights } from '../stockHeatmapEligibility.js';
import {
  STOCK_HEATMAP_ALLIED_INCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES,
  STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS,
} from './countryLists.js';
import {
  STOCK_HEATMAP_OPPORTUNITY_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
} from './viewFilters.js';

export function buildExUsCategoryView({
  name,
  columns,
  sectors,
  industries = null,
  includeCountryIsos = STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS,
  excludeListingExchanges = STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES,
  excludeCountryIsos = STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS,
  includeNameKeywords = [],
  excludeNameKeywords = [],
  industryOrNameKeywords = false,
  rankWithinView = false,
}) {
  return Object.freeze({
    name,
    columns,
    hiddenFetchMetrics: [],
    groupBy: 'sector',
    sectors,
    industries,
    priceRangeFilters: STOCK_HEATMAP_OPPORTUNITY_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: [],
    excludeListingExchanges,
    includeCountryIsos,
    excludeCountryIsos,
    includeNameKeywords,
    excludeNameKeywords,
    industryOrNameKeywords,
    dedupeByIsin: true,
    hideIncompleteRows: false,
    formulaMethod: 'weighted',
    autoRank: true,
    rankWithinView,
    weights: buildStockHeatmapOpportunityWeights(columns),
  });
}

/**
 * Allied-West name/industry view: allied issuers on any exchange, ranked within the view.
 * @param {{ name: string, columns: readonly string[], industries?: readonly string[]|null, includeNameKeywords: readonly string[], excludeNameKeywords?: readonly string[], industryOrNameKeywords?: boolean }} scope
 */
export function buildAlliedCategoryView(scope) {
  return buildExUsCategoryView({
    sectors: null,
    includeCountryIsos: STOCK_HEATMAP_ALLIED_INCLUDE_COUNTRY_ISOS,
    excludeListingExchanges: [],
    excludeCountryIsos: [],
    rankWithinView: true,
    ...scope,
  });
}
