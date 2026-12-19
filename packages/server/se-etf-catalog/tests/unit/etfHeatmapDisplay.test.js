import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHeatmapMetricDisplayProps,
  rankingDirectionToLowerIsBetter,
  resolveHeatmapVisualFamily,
} from "../../src/metrics/etfHeatmapDisplay.js";
import { ETF_METRIC_RANKING_DIRECTIONS, ETF_METRIC_SOURCES } from "../../src/metrics/etfMetricBankConstants.js";
import { getProviderMetricBySourceId } from "../../src/metrics/etfProviderMetrics.js";
import { buildEtfHeatmapMetricBank } from "../../src/metrics/etfHeatmapMetricBank.js";

describe("etfHeatmapDisplay", () => {
  it("maps LOWER_IS_BETTER to lowerIsBetter", () => {
    assert.equal(rankingDirectionToLowerIsBetter(ETF_METRIC_RANKING_DIRECTIONS.LOWER_IS_BETTER), true);
    assert.equal(rankingDirectionToLowerIsBetter(ETF_METRIC_RANKING_DIRECTIONS.HIGHER_IS_BETTER), false);
  });

  it("uses market visual family for Buydy price changes", () => {
    assert.equal(
      resolveHeatmapVisualFamily({
        sourceMetricId: "PriceChange3M",
        source: ETF_METRIC_SOURCES.BUYDY,
        group: "Performance",
      }),
      "market"
    );
    assert.equal(
      resolveHeatmapVisualFamily({
        sourceMetricId: "etfExpenseRatio",
        source: ETF_METRIC_SOURCES.EODHD,
        group: "ETF Details",
      }),
      "structural"
    );
    assert.equal(
      resolveHeatmapVisualFamily({
        sourceMetricId: "DistanceFrom3MLow",
        source: ETF_METRIC_SOURCES.BUYDY,
        group: "Technicals",
      }),
      "structural"
    );
  });

  it("marks expense ratio lower-is-better and price change higher-is-better in metric bank", () => {
    const bank = buildEtfHeatmapMetricBank();
    const expense = bank.find((entry) => entry.uiMetricId === "etfExpenseRatio");
    const change = bank.find((entry) => entry.uiMetricId === "PriceChange3M");

    assert.equal(expense?.lowerIsBetter, true);
    assert.equal(expense?.visualFamily, "structural");
    assert.equal(change?.lowerIsBetter, false);
    assert.equal(change?.visualFamily, "market");
  });

  it("builds display props from provider metric definition", () => {
    const def = getProviderMetricBySourceId("etfExpenseRatio");
    const display = buildHeatmapMetricDisplayProps(def);
    assert.equal(display.lowerIsBetter, true);
    assert.equal(display.visualFamily, "structural");
    assert.equal(display.format, "percent");
  });
});
