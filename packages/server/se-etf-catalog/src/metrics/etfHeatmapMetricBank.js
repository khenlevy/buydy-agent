import { ETF_METRIC_BANK_DEFINITIONS } from "./etfMetricBankRegistry.js";
import {
  ETF_HEATMAP_UI_METRIC_IDS,
  resolveHeatmapRegistryFieldId,
  resolveHeatmapUiMetricId,
} from "./etfHeatmapMetrics.js";
import { buildHeatmapMetricDisplayProps } from "./etfHeatmapDisplay.js";

/**
 * Build ETF heatmap column-picker entries from the metric bank (SSOT).
 * @param {{ resolveFieldDef?: (registryFieldId: string) => { label?: string, description?: string|null }|null|undefined }} [options]
 */
export function buildEtfHeatmapMetricBank({ resolveFieldDef } = {}) {
  const uiSet = new Set(ETF_HEATMAP_UI_METRIC_IDS);

  return ETF_METRIC_BANK_DEFINITIONS.map((def) => {
    const uiMetricId = resolveHeatmapUiMetricId(def.metricId);
    const heatmapId = uiMetricId && uiSet.has(uiMetricId) ? uiMetricId : null;
    const registryId = heatmapId ? resolveHeatmapRegistryFieldId(heatmapId) : null;
    const field = registryId && resolveFieldDef ? resolveFieldDef(registryId) : null;
    const display = buildHeatmapMetricDisplayProps(def, field);

    return {
      id: heatmapId || def.metricId,
      bankMetricId: def.metricId,
      uiMetricId: heatmapId,
      heatmapSupported: Boolean(heatmapId),
      label: field?.label ?? def.label,
      description: field?.description ?? def.description ?? null,
      group: def.group || "Other",
      rankingDirection: display.rankingDirection,
      lowerIsBetter: display.lowerIsBetter,
      visualFamily: display.visualFamily,
      format: display.format,
    };
  });
}

/** @param {ReturnType<typeof buildEtfHeatmapMetricBank>} metricBank */
export function getEtfHeatmapMetricGroups(metricBank) {
  return [...new Set(metricBank.map((m) => m.group).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
}
