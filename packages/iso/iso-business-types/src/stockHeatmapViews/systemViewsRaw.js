/** Registry of every built-in stock heatmap view definition, keyed by view id in display order. */
import {
  STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
  STOCK_HEATMAP_DEFIANT_LOSERS_COLUMNS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE,
  STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS,
} from '../stockHeatmapEligibility.js';
import {
  STOCK_HEATMAP_AGENT_BUY_BAR_READY_VIEW_ID,
  STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID,
  STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID,
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
  STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID,
} from './viewIds.js';
import {
  STOCK_HEATMAP_AGENT_BUY_BAR_READY_COLUMNS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
} from './viewColumns.js';
import {
  STOCK_HEATMAP_AGENT_BUY_BAR_CASH_QUALITY_FILTER,
  STOCK_HEATMAP_DEFIANT_LOSERS_METRIC_FILTERS,
  STOCK_HEATMAP_DEFIANT_LOSERS_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
  STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_LOSER_1Y_PRICE_RANGE_FILTERS,
} from './viewFilters.js';
import { STOCK_HEATMAP_SEMICONDUCTORS_INDUSTRIES } from './sectorIndustryLists.js';
import {
  STOCK_HEATMAP_ALLIED_VIEWS,
  STOCK_HEATMAP_EX_US_VIEWS,
} from './categoryViews.js';
import { buildRankedUniverseView } from './rankedUniverseView.js';
import { STOCK_HEATMAP_COUNTRY_VIEWS } from './countryViews.js';

/** Fields shared by the whole-market screens (Top Losers, Top Triage, Defiant Losers, Agent buy bar). */
const WHOLE_MARKET_SCOPE = Object.freeze({
  groupBy: 'sector',
  sectors: null,
  industries: null,
});

export const STOCK_HEATMAP_SYSTEM_VIEWS_RAW = Object.freeze({
  [STOCK_HEATMAP_TOP_LOSERS_VIEW_ID]: Object.freeze({
    name: 'Top Losers',
    columns: STOCK_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    hiddenFetchMetrics: STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
    ...WHOLE_MARKET_SCOPE,
    priceRangeFilters: STOCK_HEATMAP_SYSTEM_DEFAULT_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS,
    hideIncompleteRows: true,
    formulaMethod: 'weighted',
    autoRank: true,
  }),
  [STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID]: Object.freeze({
    name: 'Top Triage 6m',
    columns: STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
    hiddenFetchMetrics: STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
    ...WHOLE_MARKET_SCOPE,
    priceRangeFilters: STOCK_HEATMAP_SYSTEM_LOSER_1Y_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS,
    hideIncompleteRows: true,
    formulaMethod: 'weighted',
    autoRank: true,
    weights: STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS,
    completeMetrics: STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE,
  }),
  [STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID]: Object.freeze({
    name: 'Defiant Losers',
    columns: STOCK_HEATMAP_DEFIANT_LOSERS_COLUMNS,
    hiddenFetchMetrics: [],
    ...WHOLE_MARKET_SCOPE,
    priceRangeFilters: STOCK_HEATMAP_DEFIANT_LOSERS_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: STOCK_HEATMAP_DEFIANT_LOSERS_METRIC_FILTERS,
    hideIncompleteRows: true,
    formulaMethod: 'weighted',
    autoRank: true,
  }),
  ...STOCK_HEATMAP_EX_US_VIEWS,
  ...STOCK_HEATMAP_ALLIED_VIEWS,
  [STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID]: buildRankedUniverseView({
    name: 'Semiconductors',
    groupBy: 'industry',
    industries: STOCK_HEATMAP_SEMICONDUCTORS_INDUSTRIES,
    includeCountryIsos: [],
  }),
  [STOCK_HEATMAP_AGENT_BUY_BAR_READY_VIEW_ID]: Object.freeze({
    name: 'Agent buy bar ready',
    columns: STOCK_HEATMAP_AGENT_BUY_BAR_READY_COLUMNS,
    hiddenFetchMetrics: [],
    ...WHOLE_MARKET_SCOPE,
    priceRangeFilters: STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS,
    marketSession: STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
    filters: Object.freeze([
      ...STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS,
      STOCK_HEATMAP_AGENT_BUY_BAR_CASH_QUALITY_FILTER,
    ]),
    hideIncompleteRows: false,
    formulaMethod: 'weighted',
    autoRank: true,
  }),
  ...STOCK_HEATMAP_COUNTRY_VIEWS,
});

export const STOCK_HEATMAP_SYSTEM_VIEW_IDS = Object.freeze(
  Object.keys(STOCK_HEATMAP_SYSTEM_VIEWS_RAW),
);
