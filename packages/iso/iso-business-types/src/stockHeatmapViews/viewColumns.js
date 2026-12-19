/** Visible column sets and row sorts shared by the built-in views. */
import {
  STOCK_HEATMAP_DEFAULT_FETCH_METRICS,
  STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS,
} from '../stockHeatmapEligibility.js';

export const STOCK_HEATMAP_AGENT_BUY_BAR_READY_COLUMNS = Object.freeze([
  'ValuationDCF_Upside',
  'CashROECurrent',
  'CfoToNetIncomeCurrent',
  'FCFConversionCurrent',
  'QualityAdjustedUpside',
  'PostBeatPullbackScore',
  'PlungeDislocationScore',
]);

/** Checked Mexico columns. Every country view uses this set. */
export const STOCK_HEATMAP_MEXICO_COLUMNS = Object.freeze([
  'DistanceFrom1YLow',
  'ValuationDCF_Upside',
  'PriceToEarningsChange1M',
  'PriceToEarningsChange3M',
  'DistanceFrom6MLow',
  'PriceToEarningsChange6M',
  'NetDebtToEBITDACurrent',
  'NetDebtToEBITDAChange3M',
  'NetDebtToEBITDAChange6M',
  'EBITDACurrent',
  'EBITDAGrowth3M',
  'EBITDAGrowth6M',
  'ROECurrent',
  'CapexToSalesCurrent',
  'FCFYieldCurrent',
  'FCFMarginCurrent',
]);

/**
 * Lexicographic row order on directional percentiles (higher = first).
 * 1Y gap and P/E change invert, so this puts the biggest losers and the
 * cheapest multiple moves first. DCF keeps the highest upside first.
 */
export const STOCK_HEATMAP_MEXICO_SORTS = Object.freeze([
  Object.freeze({ field: 'DistanceFrom1YLow', order: 'desc' }),
  Object.freeze({ field: 'ValuationDCF_Upside', order: 'desc' }),
  Object.freeze({ field: 'PriceToEarningsChange1M', order: 'desc' }),
  Object.freeze({ field: 'PriceToEarningsChange3M', order: 'desc' }),
]);

/** Visible columns in the Top Losers system view (14). */
export const STOCK_HEATMAP_SYSTEM_DEFAULT_COLUMNS = Object.freeze([
  ...STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS,
]);

/** API fetch set for the default view (visible + hidden filter fields). */
export const STOCK_HEATMAP_SYSTEM_DEFAULT_FETCH_METRICS = Object.freeze([
  ...STOCK_HEATMAP_DEFAULT_FETCH_METRICS,
]);
