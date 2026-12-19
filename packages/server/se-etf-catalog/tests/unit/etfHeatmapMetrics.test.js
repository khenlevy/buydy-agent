import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ETF_PROVIDER_METRIC_DEFINITIONS } from "../../src/metrics/etfProviderMetrics.js";
import {
  ETF_HEATMAP_DEFAULT_UI_METRIC_IDS,
  ETF_HEATMAP_UI_METRIC_IDS,
  ETF_HEATMAP_UI_TO_BANK_METRIC_ID,
  getEtfHeatmapBankMetricIds,
  normalizeHeatmapMetricId,
  normalizeHeatmapMetricIds,
  resolveHeatmapBankMetricId,
  resolveHeatmapRegistryFieldId,
  resolveHeatmapUiMetricId,
} from "../../src/metrics/etfHeatmapMetrics.js";
import { getEtfHeatmapPercentileMetricIds } from "../../src/metrics/etfPercentileRules.js";
import {
  buildEtfHeatmapMetricBank,
  getEtfHeatmapMetricGroups,
} from "../../src/metrics/etfHeatmapMetricBank.js";

describe("etfHeatmapMetrics", () => {
  it("maps every provider metric to a heatmap UI id and bank id", () => {
    assert.equal(ETF_HEATMAP_UI_METRIC_IDS.length, ETF_PROVIDER_METRIC_DEFINITIONS.length);
    for (const def of ETF_PROVIDER_METRIC_DEFINITIONS) {
      assert.equal(ETF_HEATMAP_UI_TO_BANK_METRIC_ID[def.sourceMetricId], def.metricId);
      assert.equal(resolveHeatmapUiMetricId(def.metricId), def.sourceMetricId);
      assert.equal(resolveHeatmapBankMetricId(def.sourceMetricId), def.metricId);
    }
  });

  it("keeps legacy top-10 alias for saved URLs", () => {
    assert.equal(normalizeHeatmapMetricId("EtfTop10Weight"), "etfTop10Weight");
    assert.equal(resolveHeatmapRegistryFieldId("EtfTop10Weight"), "etfTop10Weight");
    assert.equal(
      resolveHeatmapBankMetricId("EtfTop10Weight"),
      "provider:etfTop10Weight"
    );
  });

  it("defaults to eight columns, not the full provider bank", () => {
    assert.equal(ETF_HEATMAP_DEFAULT_UI_METRIC_IDS.length, 8);
    assert.deepEqual(normalizeHeatmapMetricIds(null), [...ETF_HEATMAP_DEFAULT_UI_METRIC_IDS]);
    assert.equal(getEtfHeatmapBankMetricIds().length, 8);
  });

  it("normalizes legacy ids in query params", () => {
    assert.deepEqual(normalizeHeatmapMetricIds("EtfTop10Weight,dividendYield"), [
      "etfTop10Weight",
      "dividendYield",
    ]);
  });

  it("marks all provider metrics heatmapSupported in the metric bank", () => {
    const bank = buildEtfHeatmapMetricBank();
    const supported = bank.filter((entry) => entry.heatmapSupported);
    assert.equal(supported.length, ETF_PROVIDER_METRIC_DEFINITIONS.length);
    assert.ok(getEtfHeatmapMetricGroups(bank).length > 0);
  });

  it("keeps percentile sync aligned with heatmap UI ids", () => {
    assert.deepEqual(getEtfHeatmapPercentileMetricIds(), [...ETF_HEATMAP_UI_METRIC_IDS]);
  });
});
