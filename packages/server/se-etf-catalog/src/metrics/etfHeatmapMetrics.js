/** ETF Heatmap metric definitions and UI ↔ metric-bank id mapping. */

import { ETF_PROVIDER_METRIC_DEFINITIONS } from "./etfProviderMetrics.js";

/** Legacy UI ids kept for saved URLs and prototype fixtures. */
export const ETF_HEATMAP_UI_LEGACY_ALIASES = Object.freeze({
  EtfTop10Weight: "etfTop10Weight",
  EtfLargestHoldingWeight: "etfLargestHoldingWeight",
});

/** Default visible columns when the client omits `metrics`. */
export const ETF_HEATMAP_DEFAULT_UI_METRIC_IDS = Object.freeze([
  "etfExpenseRatio",
  "dividendYield",
  "marketCap",
  "etfTop10Weight",
  "PriceChange1M",
  "PriceChange3M",
  "DistanceFrom3MLow",
  "DrawdownFrom52WHigh",
]);

function buildUiToBankMetricIdMap() {
  /** @type {Record<string, string>} */
  const map = {};
  for (const def of ETF_PROVIDER_METRIC_DEFINITIONS) {
    map[def.sourceMetricId] = def.metricId;
  }
  for (const [legacyId, canonicalId] of Object.entries(ETF_HEATMAP_UI_LEGACY_ALIASES)) {
    if (map[canonicalId]) map[legacyId] = map[canonicalId];
  }
  return map;
}

/** All provider metrics eligible for heatmap columns and label percentiles. */
export const ETF_HEATMAP_UI_METRIC_IDS = Object.freeze(
  ETF_PROVIDER_METRIC_DEFINITIONS.map((def) => def.sourceMetricId)
);

/** Maps heatmap UI id → etf_metrics.metricId (provider metrics only). */
export const ETF_HEATMAP_UI_TO_BANK_METRIC_ID = Object.freeze(buildUiToBankMetricIdMap());

/** Default label ids surfaced when API client omits labelIds. */
export const ETF_HEATMAP_DEFAULT_LABEL_IDS = Object.freeze([
  "water",
  "crypto",
  "banks",
  "energy",
  "dividend",
  "large-cap",
]);

export function normalizeHeatmapMetricId(uiMetricId) {
  return ETF_HEATMAP_UI_LEGACY_ALIASES[uiMetricId] || uiMetricId;
}

export function resolveHeatmapRegistryFieldId(uiMetricId) {
  return normalizeHeatmapMetricId(uiMetricId);
}

export function resolveHeatmapBankMetricId(uiMetricId) {
  const normalized = normalizeHeatmapMetricId(uiMetricId);
  return ETF_HEATMAP_UI_TO_BANK_METRIC_ID[normalized] || null;
}

export function resolveHeatmapUiMetricId(bankMetricId) {
  const def = ETF_PROVIDER_METRIC_DEFINITIONS.find((entry) => entry.metricId === bankMetricId);
  return def?.sourceMetricId ?? null;
}

export function getEtfHeatmapBankMetricIds(uiMetricIds = ETF_HEATMAP_DEFAULT_UI_METRIC_IDS) {
  return uiMetricIds.map((id) => resolveHeatmapBankMetricId(id)).filter(Boolean);
}

export function normalizeHeatmapMetricIds(raw) {
  if (!raw) return [...ETF_HEATMAP_DEFAULT_UI_METRIC_IDS];

  const ids = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

  const valid = [];
  const seen = new Set();
  for (const id of ids) {
    const normalized = normalizeHeatmapMetricId(id);
    if (!ETF_HEATMAP_UI_METRIC_IDS.includes(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    valid.push(normalized);
  }

  return valid.length ? valid : [...ETF_HEATMAP_DEFAULT_UI_METRIC_IDS];
}
