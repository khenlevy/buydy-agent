import {
  PERFORMANCE_PRICE_CHANGE_METRIC_IDS,
  STOCK_PERFORMANCE_1Y_METRIC_IDS,
} from './priceMetricIds.js';

export { STOCK_PERFORMANCE_1Y_METRIC_IDS } from './priceMetricIds.js';

/** Default Top Losers visible columns (14). */
export const STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS = Object.freeze([
  'DividendYield6M',
  'DividendGrowth6M',
  'DividendGrowth1Y',
  'DebtToEquityChange6M',
  'DebtToEquityChange1Y',
  'NetDebtChange6M',
  'NetDebtChange1Y',
  'NetDebtToEBITDAChange6M',
  'NetDebtToEBITDAChange1Y',
  'EBITDAGrowth6M',
  'EBITDAGrowth1Y',
  'PriceToEarningsChange6M',
  'PriceToEarningsChange1Y',
  'ValuationDCF_Upside',
]);

/** Hidden fetch-only fields for Top Losers price filter (not shown as columns). */
export const STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS = Object.freeze([
  STOCK_PERFORMANCE_1Y_METRIC_IDS.find((id) => id.startsWith('PriceChange')) ??
    'PriceChange1Y',
]);

/**
 * Always fetched for stock heatmap (enables price range sliders without visible columns).
 */
export const STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS =
  PERFORMANCE_PRICE_CHANGE_METRIC_IDS;

/**
 * Top Triage 6m visible order: Min Gap, price context, growth, valuation,
 * return on capital, cash quality & discipline, cash valuation, leverage &
 * deleveraging trajectory, DCF.
 */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS = Object.freeze([
  'DistanceFrom5YLow',
  'DistanceFrom1YLow',
  'DistanceFrom6MLow',
  'PriceChange1Y',
  'PriceChange6M',
  'EBITDAGrowth6M',
  'EBITDAGrowth1Y',
  'PriceToEarningsCurrent',
  'PriceToEarningsChange6M',
  'ROECurrent',
  'FCFMarginCurrent',
  'FCFConversionCurrent',
  'CapexToSalesCurrent',
  'FCFYieldCurrent',
  'NetDebtToEBITDACurrent',
  'NetDebtToEBITDAChange1Y',
  'ValuationDCF_Upside',
]);

/** Price change is displayed but never scored or required for completeness. */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_CONTEXT_ONLY = Object.freeze([
  'PriceChange1Y',
  'PriceChange6M',
]);

/**
 * Required for onlyComplete ("All metrics only"). Every visible column must
 * have raw + percentile so no "-" cell appears when the checkbox is checked.
 */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE = Object.freeze([
  ...STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
]);

/** Scored inputs: optional Min Gap / ROE / FCF Conversion + required fundamentals. Not price change. */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_SCORED = Object.freeze([
  'DistanceFrom5YLow',
  'DistanceFrom1YLow',
  'DistanceFrom6MLow',
  'EBITDAGrowth6M',
  'EBITDAGrowth1Y',
  'PriceToEarningsCurrent',
  'PriceToEarningsChange6M',
  'ROECurrent',
  'FCFMarginCurrent',
  'FCFConversionCurrent',
  'CapexToSalesCurrent',
  'FCFYieldCurrent',
  'NetDebtToEBITDACurrent',
  'NetDebtToEBITDAChange1Y',
  'ValuationDCF_Upside',
]);

/**
 * Correlated families are capped so Min Gap, EBITDA, P/E, FCF, and leverage
 * groups cannot dominate DCF. Lower-is-better metrics (Min Gap, P/E, Capex/Sales,
 * Net Debt/EBITDA + 1Y change) are inverted by the shared percentile transform.
 */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS = Object.freeze({
  DistanceFrom5YLow: 0.75,
  DistanceFrom1YLow: 0.5,
  DistanceFrom6MLow: 0.25,
  EBITDAGrowth6M: 0.75,
  EBITDAGrowth1Y: 0.75,
  PriceToEarningsCurrent: 0.5,
  PriceToEarningsChange6M: 0.5,
  ROECurrent: 0.75,
  FCFMarginCurrent: 0.75,
  FCFConversionCurrent: 0.5,
  CapexToSalesCurrent: 0.5,
  FCFYieldCurrent: 0.5,
  NetDebtToEBITDACurrent: 0.75,
  NetDebtToEBITDAChange1Y: 0.5,
  ValuationDCF_Upside: 1,
});

/**
 * Defiant Losers — high opex / weak cash conversion with positive ROE.
 * Visible columns only; price sliders still use ALWAYS_FETCH_PRICE_METRICS.
 */
export const STOCK_HEATMAP_DEFIANT_LOSERS_COLUMNS = Object.freeze([
  'OpexToSalesCurrent',
  'OpexToGrossProfitCurrent',
  'GrossToEbitSpreadCurrent',
  'AccrualGapToSalesCurrent',
  'RoeCashGapCurrent',
  'ROECurrent',
  'CashROECurrent',
  'CfoToNetIncomeCurrent',
]);

/**
 * Growth-oriented Top Losers subset (no dividends).
 *
 * Score (weighted, skip nulls; PriceChange* never enters rank):
 * - EBITDA growth 6M/1Y (higher better)
 * - P/E current + change 6M/1Y (inverted: cheaper / getting cheaper)
 * - D/E and ND/EBITDA *change 1Y only* (inverted). 6M twins omitted so
 *   leverage does not outweigh growth in equal-weight scoring.
 * - DCF upside when present (nulls skipped, does not zero the row)
 *
 * Price 1Y/6M stay visible for context only (not scored).
 */
export const STOCK_HEATMAP_GROWTH_CORE_COLUMNS = Object.freeze([
  'PriceChange1Y',
  'PriceChange6M',
  'EBITDAGrowth6M',
  'EBITDAGrowth1Y',
  'PriceToEarningsCurrent',
  'PriceToEarningsChange6M',
  'PriceToEarningsChange1Y',
  'DebtToEquityChange1Y',
  'NetDebtToEBITDAChange1Y',
  'ValuationDCF_Upside',
]);

/** Levered developed sectors (RE, utilities, telecom): coverage + solvency. */
export const STOCK_HEATMAP_EX_US_GROWTH_COLUMNS = Object.freeze([
  ...STOCK_HEATMAP_GROWTH_CORE_COLUMNS,
  'InterestCoverageCurrent',
]);

/** Staples: ROE as quality, not yield. */
export const STOCK_HEATMAP_EX_US_STAPLES_COLUMNS = Object.freeze([
  ...STOCK_HEATMAP_GROWTH_CORE_COLUMNS,
  'ROECurrent',
]);

/** Energy + allied miners: cash yield when present (nulls skipped). */
export const STOCK_HEATMAP_ALLIED_CASH_GROWTH_COLUMNS = Object.freeze([
  ...STOCK_HEATMAP_GROWTH_CORE_COLUMNS,
  'FCFYieldCurrent',
]);

/** @deprecated Use STOCK_HEATMAP_EX_US_GROWTH_COLUMNS */
export const STOCK_HEATMAP_EX_US_YIELD_LEVERAGE_COLUMNS =
  STOCK_HEATMAP_EX_US_GROWTH_COLUMNS;

/** @deprecated Use STOCK_HEATMAP_EX_US_GROWTH_COLUMNS */
export const STOCK_HEATMAP_EX_US_REAL_ESTATE_COLUMNS =
  STOCK_HEATMAP_EX_US_GROWTH_COLUMNS;

/**
 * Banks: no EBITDA / net-debt / DCF. ROE + P/E level and change.
 * Price is display-only. Dividend omitted (growth screen).
 */
export const STOCK_HEATMAP_EX_US_BANKS_COLUMNS = Object.freeze([
  'PriceChange1Y',
  'PriceChange6M',
  'ROECurrent',
  'PriceToEarningsCurrent',
  'PriceToEarningsChange6M',
  'PriceToEarningsChange1Y',
]);

/**
 * Opportunity score weights (PriceChange* are listed at 1 for view payload
 * equality but never enter the composite). Growth + cheapness beat hygiene.
 */
export const STOCK_HEATMAP_OPPORTUNITY_WEIGHT_BY_METRIC = Object.freeze({
  EBITDAGrowth6M: 2,
  EBITDAGrowth1Y: 2,
  PriceToEarningsCurrent: 2,
  PriceToEarningsChange6M: 1,
  PriceToEarningsChange1Y: 1,
  ValuationDCF_Upside: 1.5,
  FCFYieldCurrent: 1.5,
  ROECurrent: 2,
  DebtToEquityChange1Y: 0.5,
  NetDebtToEBITDAChange1Y: 0.5,
  InterestCoverageCurrent: 0.5,
});

const PRICE_CHANGE_METRIC_SET = new Set(PERFORMANCE_PRICE_CHANGE_METRIC_IDS);

export function buildStockHeatmapOpportunityWeights(columns = []) {
  const weights = {};
  for (const key of columns) {
    if (typeof key !== 'string' || !key) continue;
    if (PRICE_CHANGE_METRIC_SET.has(key)) {
      weights[key] = 1;
      continue;
    }
    weights[key] = STOCK_HEATMAP_OPPORTUNITY_WEIGHT_BY_METRIC[key] ?? 1;
  }
  return Object.freeze(weights);
}

export function buildStockHeatmapFetchMetrics(
  visibleColumns = [],
  hiddenFetchMetrics = [],
) {
  const seen = new Set();
  const merged = [];
  for (const key of [...visibleColumns, ...hiddenFetchMetrics]) {
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(key);
    }
  }
  return merged;
}

/** Metrics sent to the API for the default view (visible + hidden + price metrics). */
export const STOCK_HEATMAP_DEFAULT_FETCH_METRICS = Object.freeze(
  buildStockHeatmapFetchMetrics(STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS, [
    ...STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
    ...STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  ]),
);

export const STOCK_HEATMAP_TOP_TRIAGE_6M_FETCH_METRICS = Object.freeze(
  buildStockHeatmapFetchMetrics(STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS, [
    ...STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  ]),
);

export function buildDefaultStockHeatmapFetchMetrics() {
  return [...STOCK_HEATMAP_DEFAULT_FETCH_METRICS];
}

export function metricsSignature(metrics = []) {
  return [...metrics].sort().join('|');
}

export function isDefaultStockHeatmapVisibleMetrics(metrics = []) {
  if (metrics.length !== STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS.length) {
    return false;
  }
  const expected = new Set(STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS);
  return metrics.every((key) => expected.has(key));
}

export function isDefaultStockHeatmapFetchMetrics(metrics = []) {
  return (
    metricsSignature(metrics) ===
    metricsSignature(STOCK_HEATMAP_DEFAULT_FETCH_METRICS)
  );
}

export { resolveStockHeatmapCompleteMetrics } from './heatmapCompleteMetrics.js';
