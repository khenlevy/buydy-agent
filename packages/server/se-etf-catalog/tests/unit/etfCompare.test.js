import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ETF_COMPARE_DEFAULT_METRIC_IDS,
  ETF_COMPARE_METRIC_GROUPS,
  ETF_COMPARE_PRESETS,
  ETF_COMPARE_MAX_ETFS,
  ETF_COMPARE_NO_DATA,
  assembleEtfCompare,
  buildEtfCompareMetricCatalog,
  normalizeEtfCompareSymbol,
  parseEtfCompareParams,
  parseEtfCompareSearchQuery,
  resolveEtfCompareAnchors,
  resolveEtfCompareValueFormat,
  isBroadSectorLabel,
  sectorWeightMetricIdForLabel,
  sectorWeightBankMetricIdsForLabels,
  buildEtfCompareAnchorInputs,
  rankEtfCompareSearchResults,
} from "../../src/compare/index.js";
import { getEtfHeatmapPercentileMetricIds } from "../../src/metrics/etfPercentileRules.js";

const sizes = new Map([
  ["us", 1500],
  ["equity", 2000],
  ["large-cap", 600],
  ["vanguard", 80],
  ["technology", 90],
  ["software", 40],
  ["healthcare", 60],
  ["biotech-sector", 20],
  ["communications", 25],
  ["semiconductors", 12],
  ["ai", 30],
  ["dividend", 140],
  ["tiny", 1],
]);

describe("etf compare metric catalog", () => {
  it("only lists metrics that have label percentiles", () => {
    const withPercentiles = new Set(getEtfHeatmapPercentileMetricIds());
    for (const g of ETF_COMPARE_METRIC_GROUPS) {
      for (const id of g.metricIds) assert.ok(withPercentiles.has(id), id);
    }
  });

  it("defaults and presets are all in the catalog", () => {
    const ids = new Set(buildEtfCompareMetricCatalog().map((m) => m.id));
    for (const id of ETF_COMPARE_DEFAULT_METRIC_IDS) assert.ok(ids.has(id), id);
    for (const p of ETF_COMPARE_PRESETS) for (const id of p.metricIds) assert.ok(ids.has(id), `${p.id}:${id}`);
  });

  it("carries the direction and storage format of each metric", () => {
    const byId = new Map(buildEtfCompareMetricCatalog().map((m) => [m.id, m]));
    assert.equal(byId.get("etfExpenseRatio").lowerIsBetter, true);
    assert.equal(byId.get("etfExpenseRatio").valueFormat, "fraction");
    // Every stored percentage is a fraction, whatever the EODHD source scale.
    assert.equal(byId.get("etfReturn1Y").valueFormat, "fraction");
    assert.equal(byId.get("marketCap").valueFormat, "usd");
    assert.equal(byId.get("etfHoldingsCount").rankingDirection, "DESCRIPTIVE");
  });

  it("maps units to value formats", () => {
    assert.equal(resolveEtfCompareValueFormat({ unit: "multiple" }), "multiple");
    assert.equal(resolveEtfCompareValueFormat({ unit: "count" }), "count");
    assert.equal(resolveEtfCompareValueFormat({ unit: "ratio" }), "number");
  });
});

describe("etf compare params", () => {
  it("normalizes tickers and rejects junk", () => {
    assert.equal(normalizeEtfCompareSymbol(" voo "), "VOO.US");
    assert.equal(normalizeEtfCompareSymbol("BRK.B"), "BRK.B.US");
    assert.equal(normalizeEtfCompareSymbol("VOO.US"), "VOO.US");
    assert.equal(normalizeEtfCompareSymbol("<script>"), null);
    assert.equal(normalizeEtfCompareSymbol(""), null);
  });

  it("dedupes, caps ETFs, drops unknown metrics and defaults the anchor", () => {
    const p = parseEtfCompareParams({
      symbols: "voo,VTI,voo,a,b,c,d,e,f",
      metrics: "etfExpenseRatio,notAMetric,etfExpenseRatio",
      anchor: "bogus",
    });
    assert.equal(p.symbols.length, ETF_COMPARE_MAX_ETFS);
    assert.deepEqual(p.symbols.slice(0, 2), ["VOO.US", "VTI.US"]);
    assert.deepEqual(p.uiMetricIds, ["etfExpenseRatio"]);
    assert.equal(p.anchor, "shared");
  });

  it("falls back to default metrics when none are valid", () => {
    assert.deepEqual(parseEtfCompareParams({}).uiMetricIds, [...ETF_COMPARE_DEFAULT_METRIC_IDS]);
  });

  it("sanitizes search text", () => {
    assert.equal(parseEtfCompareSearchQuery(" vanguard s&p "), "vanguard s&p");
    assert.equal(parseEtfCompareSearchQuery("$(rm)"), "");
  });
});

describe("etf compare anchors", () => {
  // etf_metrics stores sector weights as fractions (0.8 = 80%).
  const voo = {
    symbol: "VOO.US",
    labelIds: ["equity", "us", "large-cap", "vanguard", "technology", "software", "sector"],
    weights: { etfTechnologyWeight: 0.35 },
  };
  const vti = { symbol: "VTI.US", labelIds: ["equity", "us", "vanguard"] };
  const smh = {
    symbol: "SMH.US",
    labelIds: ["equity", "us", "technology", "software", "communications", "semiconductors", "ai", "theme"],
    weights: { etfTechnologyWeight: 0.8, etfCommunicationServicesWeight: 0.35 },
  };

  it("shared picks the narrowest common group and never an issuer", () => {
    const anchors = resolveEtfCompareAnchors({ anchor: "shared", etfs: [voo, vti], labelSizes: sizes });
    assert.equal(anchors.get("VOO.US").labelId, "us");
    assert.equal(anchors.get("VTI.US").labelId, "us");
  });

  it("shared returns a reason when nothing is common", () => {
    const anchors = resolveEtfCompareAnchors({
      anchor: "shared",
      etfs: [{ symbol: "A.US", labelIds: ["technology"] }, { symbol: "B.US", labelIds: ["dividend"] }],
      labelSizes: sizes,
    });
    assert.equal(anchors.get("A.US").labelId, null);
    assert.equal(anchors.get("A.US").nullReason, "NO_SHARED_GROUP");
  });

  it("sector picks the largest sector weight, industry the narrowest theme", () => {
    const sector = resolveEtfCompareAnchors({ anchor: "sector", etfs: [smh, voo], labelSizes: sizes });
    assert.equal(sector.get("SMH.US").labelId, "technology");
    assert.equal(sector.get("VOO.US").labelId, null);
    assert.equal(sector.get("VOO.US").nullReason, "NO_SECTOR_GROUP");

    const industry = resolveEtfCompareAnchors({ anchor: "industry", etfs: [smh], labelSizes: sizes });
    assert.equal(industry.get("SMH.US").labelId, "semiconductors");
  });

  it("ignores groups too small to rank", () => {
    const anchors = resolveEtfCompareAnchors({
      anchor: "shared",
      etfs: [{ symbol: "A.US", labelIds: ["tiny"] }],
      labelSizes: sizes,
    });
    assert.equal(anchors.get("A.US").labelId, null);
  });

  it("sector needs the sector to be at least half the fund", () => {
    const anchors = resolveEtfCompareAnchors({ anchor: "sector", etfs: [voo], labelSizes: sizes });
    assert.equal(anchors.get("VOO.US").labelId, null);
    assert.equal(anchors.get("VOO.US").nullReason, "NO_SECTOR_GROUP");
  });

  it("sector without weight data has no group (no fallback to category)", () => {
    const etf = { symbol: "X.US", labelIds: ["technology"], weights: {} };
    const anchors = resolveEtfCompareAnchors({ anchor: "sector", etfs: [etf], labelSizes: sizes });
    assert.equal(anchors.get("X.US").labelId, null);
  });

  it("never anchors on sector sub-labels like Software or Biotech", () => {
    const xbi = {
      symbol: "XBI.US",
      labelIds: ["healthcare", "biotech-sector"],
      weights: { etfHealthcareWeight: 0.99 },
    };
    const sector = resolveEtfCompareAnchors({ anchor: "sector", etfs: [smh, xbi], labelSizes: sizes });
    assert.equal(sector.get("SMH.US").labelId, "technology");
    assert.equal(sector.get("XBI.US").labelId, "healthcare");

    const shared = resolveEtfCompareAnchors({
      anchor: "shared",
      etfs: [{ symbol: "A.US", labelIds: ["software"] }, { symbol: "B.US", labelIds: ["software"] }],
      labelSizes: sizes,
    });
    assert.equal(shared.get("A.US").labelId, null);
  });

  it("broad sectors come from the loosest weight rule per field", () => {
    assert.equal(isBroadSectorLabel("technology"), true);
    assert.equal(isBroadSectorLabel("sector-real-estate"), true);
    assert.equal(isBroadSectorLabel("software"), false);
    assert.equal(isBroadSectorLabel("biotech-sector"), false);
    assert.equal(isBroadSectorLabel("hardware"), false);
  });

  it("derives the sector weight metric from the label rules", () => {
    assert.equal(sectorWeightMetricIdForLabel("technology"), "etfTechnologyWeight");
    assert.equal(sectorWeightMetricIdForLabel("us"), null);
  });
});

describe("assembleEtfCompare", () => {
  it("joins values and anchor percentiles, keeps nulls honest", () => {
    const anchors = new Map([
      ["VOO.US", { labelId: "us", name: "US", rootId: "geography", size: 1500, nullReason: null }],
      ["VTI.US", { labelId: "us", name: "US", rootId: "geography", size: 1500, nullReason: null }],
    ]);
    const res = assembleEtfCompare({
      symbols: ["VOO.US", "VTI.US", "NOPE.US"],
      uiMetricIds: ["etfExpenseRatio", "dividendYield"],
      anchor: "shared",
      anchors,
      nameBySymbol: new Map([
        ["VOO.US", "Vanguard S&P 500 ETF"],
        ["VTI.US", "Vanguard Total Stock Market ETF"],
      ]),
      valueRows: [
        { symbol: "VOO.US", metricId: "provider:etfExpenseRatio", value: 0.0003 },
        { symbol: "VTI.US", metricId: "provider:etfExpenseRatio", value: 0.0003 },
        { symbol: "VOO.US", metricId: "provider:dividendYield", value: null, nullReason: "MISSING_INPUT" },
      ],
      percentileRows: [
        { symbol: "VOO.US", labelId: "us", metricId: "provider:etfExpenseRatio", percentileScore: 0.04, validPeerCount: 1200 },
      ],
      asOfDate: "2026-12-04T00:00:00Z",
    });

    assert.deepEqual(res.missing, ["NOPE"]);
    assert.equal(res.etfs.length, 2);
    assert.equal(res.etfs[0].ticker, "VOO");
    assert.equal(res.etfs[0].peerGroup.labelId, "us");
    assert.deepEqual(res.cells["VOO.US"].etfExpenseRatio, {
      value: 0.0003,
      nullReason: null,
      percentile: 0.04,
      peerCount: 1200,
    });
    assert.equal(res.cells["VTI.US"].etfExpenseRatio.percentile, null);
    assert.equal(res.cells["VOO.US"].dividendYield.nullReason, "MISSING_INPUT");
    assert.equal(res.cells["VTI.US"].dividendYield.nullReason, ETF_COMPARE_NO_DATA);
    assert.equal(res.asOfDate, "2026-12-04T00:00:00.000Z");
  });
});

describe("etf compare anchor inputs", () => {
  it("maps sector labels to bank weight ids and back", () => {
    // Percent-point provider metrics are stored without the provider: prefix.
    assert.deepEqual(sectorWeightBankMetricIdsForLabels(["technology", "us", "technology"]), [
      "etfTechnologyWeight",
    ]);
    const [voo, smh] = buildEtfCompareAnchorInputs({
      symbols: ["VOO.US", "SMH.US"],
      labelsBySymbol: new Map([["SMH.US", ["technology", "semiconductors"]]]),
      weightRows: [
        { symbol: "SMH.US", metricId: "etfTechnologyWeight", value: 88.1 },
        { symbol: "SMH.US", metricId: "etfHealthcareWeight", value: null },
      ],
    });
    assert.deepEqual(voo, { symbol: "VOO.US", labelIds: [], weights: {} });
    assert.deepEqual(smh.weights, { etfTechnologyWeight: 88.1 });
  });
});

describe("etf compare search ranking", () => {
  const rows = [
    { symbol: "VOOG.US", name: "Vanguard S&P 500 Growth ETF" },
    { symbol: "VOO.US", name: "Vanguard S&P 500 ETF" },
    { symbol: "VO.US", name: "Vanguard Mid-Cap ETF" },
    { symbol: "SPY.US", name: "SPDR S&P 500 ETF Trust" },
    { symbol: "XYZ.US", name: "Covo Fund" },
  ];
  const aumBySymbol = new Map([
    ["VOO.US", 600e9],
    ["VOOG.US", 15e9],
    ["SPY.US", 590e9],
  ]);

  it("puts the exact ticker first, then prefixes by AUM", () => {
    const res = rankEtfCompareSearchResults({ query: "vo", rows, aumBySymbol, limit: 8 });
    assert.deepEqual(
      res.map((r) => r.ticker),
      ["VO", "VOO", "VOOG", "XYZ"]
    );
    assert.equal(res[1].aum, 600e9);
    assert.equal(res[0].aum, null);
  });

  it("matches names by word start before contains, and respects the limit", () => {
    const res = rankEtfCompareSearchResults({ query: "s&p 500", rows, aumBySymbol, limit: 2 });
    assert.deepEqual(
      res.map((r) => r.ticker),
      ["VOO", "SPY"]
    );
  });

  it("matches tickers only for one character", () => {
    const res = rankEtfCompareSearchResults({ query: "s", rows, aumBySymbol, limit: 8 });
    assert.deepEqual(
      res.map((r) => r.ticker),
      ["SPY"]
    );
  });
});
