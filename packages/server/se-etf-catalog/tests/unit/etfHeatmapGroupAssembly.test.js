import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseEtfHeatmapParams } from "../../src/metrics/etfHeatmapParams.js";
import {
  buildEtfHeatmapGroups,
  groupFundamentalsByLabel,
  indexPercentilesByLabelSymbol,
  indexRawMetricsBySymbol,
  summarizeEtfHeatmapGroups,
} from "../../src/metrics/etfHeatmapGroupAssembly.js";

describe("etfHeatmapParams", () => {
  it("defaults metrics and label ids when query is empty", () => {
    const params = parseEtfHeatmapParams({});
    assert.ok(params.uiMetricIds.length >= 8);
    assert.ok(params.labelIds.includes("water"));
    assert.equal(params.onlyComplete, false);
  });

  it("parses onlyComplete and universe labels", () => {
    const params = parseEtfHeatmapParams({
      metrics: "etfExpenseRatio,dividendYield",
      labelIds: "water,crypto",
      universeLabels: "us,equity",
      onlyComplete: "true",
    });
    assert.deepEqual(params.uiMetricIds, ["etfExpenseRatio", "dividendYield"]);
    assert.deepEqual(params.labelIds, ["water", "crypto"]);
    assert.deepEqual(params.universeLabelIds, ["us", "equity"]);
    assert.equal(params.onlyComplete, true);
  });

  it("parses exclude universe labels from query", () => {
    const params = parseEtfHeatmapParams({
      labels: "us",
      excludeLabels: "crypto,bonds",
    });
    assert.deepEqual(params.universeLabelIds, ["us"]);
    assert.deepEqual(params.excludeUniverseLabelIds, ["crypto", "bonds"]);
  });
});

describe("etfHeatmapGroupAssembly", () => {
  const catalogBySymbol = new Map([
    ["SPY.US", { symbol: "SPY.US", name: "SPDR S&P 500", isMajorIndexLike: true }],
  ]);
  const activeSymbols = new Set(["SPY.US", "VOO.US"]);
  const nameBySymbol = new Map([
    ["SPY.US", "SPDR S&P 500"],
    ["VOO.US", "Vanguard S&P 500"],
  ]);

  it("groups members by label and applies universe filter", () => {
    const docs = [
      {
        symbol: "SPY.US",
        computedLabels: ["water", "us", "equity"],
        fundamentals: { General: { Name: "SPY", Category: "Large Blend" } },
      },
      {
        symbol: "VOO.US",
        computedLabels: ["water"],
        fundamentals: { General: { Name: "VOO", Category: "Large Blend" } },
      },
    ];

    const membersByLabel = groupFundamentalsByLabel(docs, ["water"], {
      activeSymbols,
      nameBySymbol,
      catalogBySymbol,
      universeLabelIds: ["us"],
    });

    assert.equal(membersByLabel.get("water").length, 1);
    assert.equal(membersByLabel.get("water")[0].symbol, "SPY.US");
  });

  it("excludes members matching exclude universe labels", () => {
    const docs = [
      {
        symbol: "SPY.US",
        computedLabels: ["water", "us", "equity"],
        fundamentals: { General: { Name: "SPY", Category: "Large Blend" } },
      },
      {
        symbol: "BITO.US",
        computedLabels: ["water", "crypto", "us"],
        fundamentals: { General: { Name: "BITO", Category: "Crypto" } },
      },
    ];

    const membersByLabel = groupFundamentalsByLabel(docs, ["water"], {
      activeSymbols: new Set(["SPY.US", "BITO.US"]),
      nameBySymbol,
      catalogBySymbol,
      universeLabelIds: [],
      excludeUniverseLabelIds: ["crypto"],
    });

    assert.equal(membersByLabel.get("water").length, 1);
    assert.equal(membersByLabel.get("water")[0].symbol, "SPY.US");
  });

  it("builds groups and filters onlyComplete children", () => {
    const membersByLabel = new Map([
      [
        "water",
        [
          {
            symbol: "SPY.US",
            name: "SPDR S&P 500",
            category: "Large Blend",
            labels: ["water", "us"],
          },
        ],
      ],
    ]);

    const rawBySymbol = indexRawMetricsBySymbol([
      { symbol: "SPY.US", metricId: "provider:etfExpenseRatio", value: 0.0009 },
    ]);
    const percentilesByLabelSymbol = indexPercentilesByLabelSymbol([
      {
        labelId: "water",
        symbol: "SPY.US",
        metricId: "provider:etfExpenseRatio",
        percentileScore: 0.75,
      },
    ]);

    const incomplete = buildEtfHeatmapGroups({
      labelIds: ["water"],
      uiMetricIds: ["etfExpenseRatio", "dividendYield"],
      membersByLabel,
      rawBySymbol,
      percentilesByLabelSymbol,
      aggregatesByLabelMetric: new Map(),
      onlyComplete: true,
    });
    assert.equal(incomplete.length, 0);

    const complete = buildEtfHeatmapGroups({
      labelIds: ["water"],
      uiMetricIds: ["etfExpenseRatio"],
      membersByLabel,
      rawBySymbol,
      percentilesByLabelSymbol,
      aggregatesByLabelMetric: new Map(),
      onlyComplete: true,
    });
    assert.equal(complete.length, 1);
    assert.equal(complete[0].children.length, 1);
    assert.equal(complete[0].children[0].percentiles.etfExpenseRatio, 0.75);

    const summary = summarizeEtfHeatmapGroups(complete);
    assert.equal(summary.labelCount, 1);
    assert.equal(summary.etfCount, 1);
  });

  it("onlyComplete keeps small label groups when raw exists but percentiles are absent", () => {
    const membersByLabel = new Map([
      [
        "rare-earth",
        [
          {
            symbol: "REMX.US",
            name: "VanEck Rare Earth/Strategic Metals ETF",
            category: "Materials",
            labels: ["rare-earth"],
          },
          {
            symbol: "REXC.US",
            name: "Sprott Rare Earths Ex-China ETF",
            category: "Materials",
            labels: ["rare-earth"],
          },
        ],
      ],
    ]);

    const rawBySymbol = indexRawMetricsBySymbol([
      { symbol: "REMX.US", metricId: "provider:DistanceFrom1YLow", value: 0.12 },
      { symbol: "REXC.US", metricId: "provider:DistanceFrom1YLow", value: 0.08 },
      { symbol: "REMX.US", metricId: "provider:marketCap", value: 2_000_000_000 },
      { symbol: "REXC.US", metricId: "provider:marketCap", value: 75_000_000 },
    ]);

    const groups = buildEtfHeatmapGroups({
      labelIds: ["rare-earth"],
      uiMetricIds: ["DistanceFrom1YLow", "marketCap"],
      membersByLabel,
      rawBySymbol,
      percentilesByLabelSymbol: new Map(),
      aggregatesByLabelMetric: new Map(),
      onlyComplete: true,
    });

    assert.equal(groups.length, 1);
    assert.equal(groups[0].children.length, 2);
    assert.equal(groups[0].children[0].raw.DistanceFrom1YLow, 0.12);
  });
});
