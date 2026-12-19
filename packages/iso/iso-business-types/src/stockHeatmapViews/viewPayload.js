/** Normalize a stock heatmap view payload for API persistence and apply. */
import { normalizeMarketSessionFilter } from '../marketSessionFilter.js';
import {
  nonBlankStrings,
  normalizeMetricFilters,
  normalizeSorts,
  normalizeStringArray,
  normalizeViewPriceRangeFilters,
  normalizeWeights,
} from './viewPayloadFields.js';

const VALID_GROUP_BY = new Set(['sector', 'industry']);
const VALID_FORMULA_METHODS = new Set(['weighted', 'geometric']);

function oneOf(allowed, value, fallback) {
  return allowed.has(value) ? value : fallback;
}

function stringListOrEmpty(raw) {
  return normalizeStringArray(raw) ?? [];
}

/** Listing-exchange, issuer-country and name-keyword scope of the view. */
function normalizeUniverseScope(raw) {
  return {
    excludeListingExchanges: stringListOrEmpty(raw.excludeListingExchanges),
    includeCountryIsos: stringListOrEmpty(raw.includeCountryIsos),
    excludeCountryIsos: stringListOrEmpty(raw.excludeCountryIsos),
    includeNameKeywords: stringListOrEmpty(raw.includeNameKeywords),
    excludeNameKeywords: stringListOrEmpty(raw.excludeNameKeywords),
    industryOrNameKeywords: raw.industryOrNameKeywords === true,
    dedupeByIsin: raw.dedupeByIsin === true,
    rankWithinView: raw.rankWithinView === true,
  };
}

/** Normalize stock heatmap view payload for API persistence and apply. */
export function normalizeStockHeatmapViewPayload(raw = {}) {
  return {
    screen: 'stock-heatmap',
    columns: nonBlankStrings(raw.columns, []),
    hideIncompleteRows: raw.hideIncompleteRows !== false,
    groupBy: oneOf(VALID_GROUP_BY, raw.groupBy, 'sector'),
    sectors: normalizeStringArray(raw.sectors),
    industries: normalizeStringArray(raw.industries),
    priceRangeFilters: normalizeViewPriceRangeFilters(raw.priceRangeFilters),
    marketSession: normalizeMarketSessionFilter(raw.marketSession),
    formulaMethod: oneOf(VALID_FORMULA_METHODS, raw.formulaMethod, 'weighted'),
    labels: [],
    excludeLabels: [],
    ...normalizeUniverseScope(raw),
    weights: normalizeWeights(raw.weights),
    completeMetrics: nonBlankStrings(raw.completeMetrics, undefined),
    filters: normalizeMetricFilters(raw.filters),
    sorts: normalizeSorts(raw.sorts),
    sort: null,
    order: null,
  };
}
