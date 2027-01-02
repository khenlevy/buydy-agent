/**
 * Which heatmap columns and screener fields a market can show. Browser-safe.
 */
import { parseEtfMarketParam } from "../etfMarkets.js";
import { ETF_PROVIDER_METRIC_DEFINITIONS } from "./etfProviderMetrics.js";
import {
  ETF_HEATMAP_DEFAULT_UI_METRIC_IDS,
  normalizeHeatmapMetricId,
} from "./etfHeatmapMetrics.js";

/**
 * Heatmap column and screener field ids whose metric the market leaves null
 * (e.g. total assets for Canada). Empty for the US.
 *
 * @param {unknown} marketParam "CA", "US" or an EtfMarket
 * @returns {ReadonlySet<string>}
 */
export function etfMarketUnavailableFieldIds(marketParam) {
  const market =
    marketParam && typeof marketParam === "object" && "unsupportedMetricIds" in marketParam
      ? marketParam
      : parseEtfMarketParam(marketParam);
  const unsupported = new Set(market.unsupportedMetricIds);
  return new Set(
    ETF_PROVIDER_METRIC_DEFINITIONS.filter((def) => unsupported.has(def.metricId)).map(
      (def) => def.sourceMetricId
    )
  );
}

/**
 * The ids the market can show, in their order. Legacy aliases count as their
 * canonical id.
 *
 * @param {unknown} marketParam
 * @param {string[]} fieldIds
 */
export function filterEtfMarketFieldIds(marketParam, fieldIds) {
  const unavailable = etfMarketUnavailableFieldIds(marketParam);
  if (!unavailable.size) return [...fieldIds];
  return fieldIds.filter((id) => !unavailable.has(normalizeHeatmapMetricId(id)));
}

/**
 * Heatmap columns for a market: the requested ones it can show, or else the
 * default columns it can show, so a Canadian heatmap never asks for a column
 * that is empty for every ETF (which would hide every row).
 *
 * @param {unknown} marketParam
 * @param {string[]} uiMetricIds normalized heatmap column ids
 */
export function etfMarketHeatmapMetricIds(marketParam, uiMetricIds) {
  const kept = filterEtfMarketFieldIds(marketParam, uiMetricIds);
  return kept.length
    ? kept
    : filterEtfMarketFieldIds(marketParam, ETF_HEATMAP_DEFAULT_UI_METRIC_IDS);
}

/**
 * Filter rules the market can apply. A rule on a field the market leaves empty
 * (e.g. "AUM at least $10M" in Canada) would drop every row, so it is left out.
 *
 * @template {{ field?: string }} T
 * @param {unknown} marketParam
 * @param {T[]} rules
 * @returns {T[]}
 */
export function filterEtfMarketRules(marketParam, rules) {
  if (!Array.isArray(rules) || !rules.length) return rules;
  const unavailable = etfMarketUnavailableFieldIds(marketParam);
  if (!unavailable.size) return rules;
  return rules.filter((rule) => !unavailable.has(normalizeHeatmapMetricId(rule?.field)));
}
