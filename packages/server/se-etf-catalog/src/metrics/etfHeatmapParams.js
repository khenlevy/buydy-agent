import { parseLabelsParam, parseExcludeLabelsParam } from "../labels/etfLabelEngine.js";
import {
  ETF_HEATMAP_DEFAULT_LABEL_IDS,
  normalizeHeatmapMetricIds,
  getEtfHeatmapBankMetricIds,
} from "./etfHeatmapMetrics.js";
import { parseEtfMarketParam } from "../etfMarkets.js";
import { etfMarketHeatmapMetricIds } from "./etfMarketMetrics.js";

function parseOnlyComplete(raw) {
  if (raw === true || raw === "true" || raw === "1") return true;
  return false;
}

/**
 * Parse comma-separated label ids for heatmap row groups.
 * @param {string|string[]|null|undefined} raw
 * @returns {string[]}
 */
export function parseHeatmapLabelIdsParam(raw) {
  if (!raw || (typeof raw === "string" && !raw.trim())) {
    return [...ETF_HEATMAP_DEFAULT_LABEL_IDS];
  }
  const ids = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  return ids.length ? ids : [...ETF_HEATMAP_DEFAULT_LABEL_IDS];
}

/**
 * Normalize ETF heatmap query params (pure — no DB).
 * @param {object} query
 */
export function parseEtfHeatmapParams(query = {}) {
  // Each market is its own peer group; US unless the caller asks for CA.
  const market = parseEtfMarketParam(query.market);
  const uiMetricIds = etfMarketHeatmapMetricIds(market, normalizeHeatmapMetricIds(query.metrics));
  const labelIds = parseHeatmapLabelIdsParam(query.labelIds);
  const universeLabelIds = parseLabelsParam(query.universeLabels ?? query.labels);
  const excludeUniverseLabelIds = parseExcludeLabelsParam(query.excludeLabels);
  const onlyComplete = parseOnlyComplete(query.onlyComplete);

  return {
    market,
    uiMetricIds,
    bankMetricIds: getEtfHeatmapBankMetricIds(uiMetricIds),
    labelIds,
    universeLabelIds,
    excludeUniverseLabelIds,
    onlyComplete,
  };
}
