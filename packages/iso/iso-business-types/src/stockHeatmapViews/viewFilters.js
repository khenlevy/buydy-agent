/** Price-band, metric and market-session filters used by the built-in views. */
import { DEFAULT_MARKET_SESSION_FILTER } from '../marketSessionFilter.js';

/** No price-band restriction — a country universe, not a 1Y selloff screen. */
export const STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS = Object.freeze({});

export const STOCK_HEATMAP_SYSTEM_DEFAULT_PRICE_RANGE_FILTERS = Object.freeze({
  '1Y': [-100, 0],
});

/** Shared 1Y loser band for built-in views (Top Losers + Top Triage 6m). */
export const STOCK_HEATMAP_SYSTEM_LOSER_1Y_PRICE_RANGE_FILTERS =
  STOCK_HEATMAP_SYSTEM_DEFAULT_PRICE_RANGE_FILTERS;

/** DCF upside >= 50% — narrows to high-conviction names (decimal storage). */
export const STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER = Object.freeze({
  field: 'ValuationDCF_Upside',
  op: 'gte',
  value: 0.5,
});

/** Default metric filters for built-in loser/triage views. */
export const STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS = Object.freeze([
  STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER,
]);

/** Agent buy-bar view only. Top Losers and Top Triage keep the shared DCF filter. */
export const STOCK_HEATMAP_AGENT_BUY_BAR_CASH_QUALITY_FILTER = Object.freeze({
  field: 'cashQuality.quality',
  op: 'eq',
  value: 'HIGH',
});

/** Positive accounting ROE — the “still making profit” half of Defiant Losers. */
export const STOCK_HEATMAP_DEFIANT_LOSERS_MIN_ROE_FILTER = Object.freeze({
  field: 'ROECurrent',
  op: 'gte',
  value: 0,
});

/** Opex at least 25% of sales — high cost load (decimal). */
export const STOCK_HEATMAP_DEFIANT_LOSERS_MIN_OPEX_TO_SALES_FILTER =
  Object.freeze({
    field: 'OpexToSalesCurrent',
    op: 'gte',
    value: 0.25,
  });

/** ROE minus cash ROE ≥ 0 — paper return is at least as strong as cash return. */
export const STOCK_HEATMAP_DEFIANT_LOSERS_MIN_ROE_CASH_GAP_FILTER =
  Object.freeze({
    field: 'RoeCashGapCurrent',
    op: 'gte',
    value: 0,
  });

export const STOCK_HEATMAP_DEFIANT_LOSERS_METRIC_FILTERS = Object.freeze([
  STOCK_HEATMAP_DEFIANT_LOSERS_MIN_ROE_FILTER,
  STOCK_HEATMAP_DEFIANT_LOSERS_MIN_OPEX_TO_SALES_FILTER,
  STOCK_HEATMAP_DEFIANT_LOSERS_MIN_ROE_CASH_GAP_FILTER,
]);

/** Soft 1Y selloff: still down on the year, not a crash-only screen. */
export const STOCK_HEATMAP_OPPORTUNITY_PRICE_RANGE_FILTERS = Object.freeze({
  '1Y': [-80, 0],
});

/** No price-band restriction — this view is cost/ROI, not a 1Y selloff screen. */
export const STOCK_HEATMAP_DEFIANT_LOSERS_PRICE_RANGE_FILTERS = Object.freeze(
  {},
);

/** Both open and closed — show all exchanges until user narrows the filter. */
export const STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION = Object.freeze([
  ...DEFAULT_MARKET_SESSION_FILTER,
]);
