import { ETF_HEATMAP_UI_METRIC_IDS } from "./etfHeatmapMetrics.js";

/** Version stamp for label-context percentile records. */
export const ETF_PERCENTILES_V1_0 = "ETF_PERCENTILES_V1.0";

/** Minimum ETFs in a label to run percentile job for that label. */
export const ETF_LABEL_MIN_ETF_COUNT = 3;

/** Minimum valid peer values to write percentiles (job gate). Align with ETF_LABEL_MIN_ETF_COUNT. */
export const ETF_PERCENTILE_MIN_PEERS = 3;

/** UI sparse display threshold (matches prototype). */
export const ETF_PERCENTILE_UI_MIN_SAMPLE = 2;

/** Metrics eligible for heatmap percentile sync (UI ids). */
export function getEtfHeatmapPercentileMetricIds() {
  return [...ETF_HEATMAP_UI_METRIC_IDS];
}
