/** Stable system view ids (not Mongo ObjectIds), including legacy aliases. */
import { STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID } from '../stockHeatmapMetricPlan.js';

/** Stable id — not a Mongo ObjectId. */
export const STOCK_HEATMAP_TOP_LOSERS_VIEW_ID =
  '__system:stock-heatmap-top-losers__';

/**
 * @deprecated Renamed to Top Losers — kept for URL/view-id migration.
 */
export const STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID =
  '__system:stock-heatmap-price-plunge__';

/** @deprecated Use STOCK_HEATMAP_TOP_LOSERS_VIEW_ID */
export const STOCK_HEATMAP_SYSTEM_DEFAULT_VIEW_ID =
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID;

/** Stable id — not a Mongo ObjectId. */
export const STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID =
  STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID;

/** Stable id — not a Mongo ObjectId. */
export const STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID =
  '__system:stock-heatmap-defiant-losers__';

/** Stable ids — not Mongo ObjectIds. */
export const STOCK_HEATMAP_EX_US_REAL_ESTATE_VIEW_ID =
  '__system:stock-heatmap-ex-us-real-estate__';
export const STOCK_HEATMAP_EX_US_UTILITIES_VIEW_ID =
  '__system:stock-heatmap-ex-us-utilities__';
export const STOCK_HEATMAP_EX_US_TELECOM_VIEW_ID =
  '__system:stock-heatmap-ex-us-telecom__';
export const STOCK_HEATMAP_EX_US_ENERGY_VIEW_ID =
  '__system:stock-heatmap-ex-us-energy__';
export const STOCK_HEATMAP_EX_US_STAPLES_VIEW_ID =
  '__system:stock-heatmap-ex-us-staples__';
export const STOCK_HEATMAP_EX_US_BANKS_VIEW_ID =
  '__system:stock-heatmap-ex-us-banks__';
export const STOCK_HEATMAP_ALLIED_RARE_EARTHS_VIEW_ID =
  '__system:stock-heatmap-allied-rare-earths__';
export const STOCK_HEATMAP_ALLIED_BATTERY_METALS_VIEW_ID =
  '__system:stock-heatmap-allied-battery-metals__';
export const STOCK_HEATMAP_ALLIED_STRATEGIC_MINERALS_VIEW_ID =
  '__system:stock-heatmap-allied-strategic-minerals__';
export const STOCK_HEATMAP_ALLIED_URANIUM_VIEW_ID =
  '__system:stock-heatmap-allied-uranium__';
export const STOCK_HEATMAP_ALLIED_GOLD_PGM_VIEW_ID =
  '__system:stock-heatmap-allied-gold-pgm__';
export const STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID =
  '__system:stock-heatmap-semiconductors__';
export const STOCK_HEATMAP_MEXICO_VIEW_ID = '__system:stock-heatmap-mexico__';
export const STOCK_HEATMAP_AGENT_BUY_BAR_READY_VIEW_ID =
  '__system:stock-heatmap-agent-buy-bar-ready__';
