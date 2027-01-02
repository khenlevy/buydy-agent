import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  etfMarketHeatmapMetricIds,
  etfMarketUnavailableFieldIds,
  filterEtfMarketRules,
  filterEtfMarketFieldIds,
} from "../../src/metrics/etfMarketMetrics.js";
import { parseEtfHeatmapParams } from "../../src/metrics/etfHeatmapParams.js";
import { ETF_HEATMAP_DEFAULT_UI_METRIC_IDS } from "../../src/metrics/etfHeatmapMetrics.js";
import { ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS } from "../../src/metrics/etfHeatmapViews.js";
import { ETF_MARKETS } from "../../src/etfMarkets.js";

describe("ETF market columns", () => {
  it("the US can show every column", () => {
    assert.equal(etfMarketUnavailableFieldIds("US").size, 0);
    assert.deepEqual(filterEtfMarketFieldIds("US", ETF_HEATMAP_DEFAULT_UI_METRIC_IDS), [
      ...ETF_HEATMAP_DEFAULT_UI_METRIC_IDS,
    ]);
  });

  it("Canada drops AUM, expense ratio and holdings columns", () => {
    const unavailable = etfMarketUnavailableFieldIds("CA");
    for (const id of ["marketCap", "etfExpenseRatio", "etfTop10Weight", "etfHoldingsCount"]) {
      assert.ok(unavailable.has(id), id);
    }
    assert.ok(!unavailable.has("dividendYield"));
    assert.ok(!unavailable.has("PriceChange1M"));
    assert.deepEqual(etfMarketUnavailableFieldIds(ETF_MARKETS.CA), unavailable);
  });

  it("legacy column ids count as their canonical id", () => {
    assert.deepEqual(filterEtfMarketFieldIds("CA", ["EtfTop10Weight", "dividendYield"]), [
      "dividendYield",
    ]);
  });

  it("the default overview view keeps columns in Canada", () => {
    const columns = etfMarketHeatmapMetricIds("CA", [...ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS]);
    assert.deepEqual(columns, ["DistanceFrom1YLow", "dividendYield"]);
  });

  it("falls back to the market-safe defaults when nothing is left", () => {
    const columns = etfMarketHeatmapMetricIds("CA", ["marketCap"]);
    assert.ok(columns.length > 0);
    assert.ok(!columns.includes("marketCap"));
  });

  it("drops filters on fields the market leaves empty", () => {
    const rules = [
      { field: "marketCap", op: "gte", value: 10_000_000 },
      { field: "dividendYield", op: "gte", value: 0.02 },
    ];
    assert.deepEqual(filterEtfMarketRules("CA", rules), [rules[1]]);
    assert.equal(filterEtfMarketRules("US", rules), rules);
  });

  it("the heatmap params carry the market and its columns", () => {
    const us = parseEtfHeatmapParams({ metrics: "marketCap,dividendYield" });
    assert.equal(us.market.market, "US");
    assert.deepEqual(us.uiMetricIds, ["marketCap", "dividendYield"]);
    const ca = parseEtfHeatmapParams({ metrics: "marketCap,dividendYield", market: "CA" });
    assert.equal(ca.market.market, "CA");
    assert.deepEqual(ca.uiMetricIds, ["dividendYield"]);
    assert.deepEqual(ca.bankMetricIds, ["provider:dividendYield"]);
  });
});
