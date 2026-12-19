import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  attachOpportunityRanks,
  filterHeatmapCompaniesForAgent,
  shapeHeatmapForAgent,
} from "../../src/shapers/heatmap.js";

const ROW = {
  symbol: "AAA.US",
  sector: "Tech",
  industry: "Chips",
  countryISO: "US",
  name: "Alpha Chips",
  raw: { PE: 12, Note: "Fab heavy", Empty: null, valuationDCF: { upsidePct: 0.3 } },
};

/** Symbols kept when ROW-like rows are filtered by one rule. */
const keeps = (rule, row = ROW) =>
  filterHeatmapCompaniesForAgent([row], { filters: [rule] }).length === 1;

describe("heatmap filter rules", () => {
  it("matches value operators on the raw cell", () => {
    assert.equal(keeps({ field: "sector", op: "in", value: ["Tech"] }), true);
    assert.equal(keeps({ field: "sector", op: "in", value: "Tech" }), false);
    assert.equal(keeps({ field: "sector", op: "notIn", value: ["Tech"] }), false);
    assert.equal(keeps({ field: "sector", op: "notIn", value: "Tech" }), true);
    assert.equal(keeps({ field: "Note", op: "contains", value: "FAB" }), true);
    assert.equal(keeps({ field: "PE", op: "contains", value: "1" }), false);
    assert.equal(keeps({ field: "PE", op: "eq", value: 12 }), true);
    assert.equal(keeps({ field: "PE", op: "eq", value: "12" }), false);
  });

  it("matches numeric operators and reads nested dbField paths", () => {
    assert.equal(keeps({ field: "PE", op: " gte ", value: "12" }), true);
    assert.equal(keeps({ field: "PE", op: "gt", value: 12 }), false);
    assert.equal(keeps({ field: "PE", op: "lte", value: 12 }), true);
    assert.equal(keeps({ field: "PE", op: "lt", value: 12 }), false);
    assert.equal(keeps({ field: "PE", op: "between", value: [10, 12] }), true);
    assert.equal(keeps({ field: "PE", op: "between", value: [13, 20] }), false);
    assert.equal(keeps({ field: "PE", op: "between", value: [1] }), true);
    assert.equal(keeps({ field: "ValuationDCF_Upside", op: "gt", value: 0.2 }), true);
  });

  it("passes malformed rules and unknown operators, but not on a missing number", () => {
    assert.equal(keeps({ field: "PE" }), true);
    assert.equal(keeps(null), true);
    assert.equal(keeps({ field: "PE", op: "near", value: 1 }), true);
    assert.equal(keeps({ field: "PE", op: "toString", value: 1 }), true);
    assert.equal(keeps({ field: "Empty", op: "near", value: 1 }), false);
    assert.equal(keeps({ field: "Empty", op: "gte", value: 0 }), false);
    assert.equal(keeps({ field: "Missing", op: "lt", value: 0 }), false);
  });
});

describe("filterHeatmapCompaniesForAgent", () => {
  const rows = [
    {
      symbol: "A",
      sector: "Tech",
      industry: "Chips",
      name: "Alpha",
      isin: "X1",
      raw: { PriceChange1M: 0.05 },
    },
    {
      symbol: "B",
      sector: "Energy",
      industry: "Oil",
      name: "Solar Beta",
      isin: "X2",
      raw: { PriceChange1M: 0.5 },
    },
    { symbol: "C", sector: "Tech", industry: "Software", name: "Gamma", isin: "X1", raw: {} },
  ];
  const symbols = (spec) => filterHeatmapCompaniesForAgent(rows, spec).map((row) => row.symbol);

  it("applies sector, industry and keyword stages", () => {
    assert.deepEqual(symbols({ sectors: ["Tech"] }), ["A", "C"]);
    // Keywords widen the sector stage, then the include stage keeps only keyword matches.
    assert.deepEqual(symbols({ sectors: ["Tech"], includeNameKeywords: ["solar"] }), ["B"]);
    assert.deepEqual(symbols({ industries: ["Oil", "Chips"] }), ["A", "B"]);
    assert.deepEqual(
      symbols({
        industries: ["Chips"],
        industryOrNameKeywords: true,
        includeNameKeywords: ["solar"],
      }),
      ["A", "B"]
    );
    assert.deepEqual(symbols({ includeNameKeywords: ["gamma"] }), ["C"]);
    assert.deepEqual(symbols({ excludeNameKeywords: ["gamma"] }), ["A", "B"]);
  });

  it("dedupes by ISIN and applies price bands in percent", () => {
    assert.deepEqual(symbols({ dedupeByIsin: true }), ["A", "B"]);
    assert.deepEqual(symbols({ priceRangeFilters: { "1M": [0, 10] } }), ["A"]);
    assert.deepEqual(symbols({ priceRangeFilters: { "1M": [-100, 100], "9Y": [0, 1] } }), [
      "A",
      "B",
      "C",
    ]);
  });

  it("returns [] for an empty or missing list", () => {
    assert.deepEqual(filterHeatmapCompaniesForAgent([], {}), []);
    assert.deepEqual(filterHeatmapCompaniesForAgent(null), []);
  });
});

describe("attachOpportunityRanks", () => {
  const rows = [
    { symbol: "A", percentiles: { PE: 0.5, DebtToEquityCurrent: 0.2 } },
    { symbol: "B", percentiles: { PE: 0.9 } },
    { symbol: "C", percentiles: { PE: 0, DebtToEquityCurrent: 0.1 } },
  ];

  it("weights percentiles, inverts lower-is-better metrics and sorts by score", () => {
    const ranked = attachOpportunityRanks(rows, {
      scoredMetrics: ["PE", "DebtToEquityCurrent"],
      weights: { PE: 3 },
    });
    assert.deepEqual(
      ranked.map((row) => [row.symbol, row.opportunityScore]),
      [
        ["B", 0.9],
        ["A", 0.575],
        ["C", 0.225],
      ]
    );
  });

  it("scores a geometric mean and zeroes a missing metric", () => {
    const ranked = attachOpportunityRanks(rows, {
      scoredMetrics: ["PE", "DebtToEquityCurrent"],
      method: "geometric",
    });
    assert.deepEqual(
      ranked.map((row) => [row.symbol, row.opportunityScore]),
      [
        ["A", 0.6325],
        ["B", 0],
        ["C", 0],
      ]
    );
  });

  it("returns the same list when no metric is scored", () => {
    assert.equal(attachOpportunityRanks(rows, {}), rows);
  });
});

describe("shapeHeatmapForAgent", () => {
  const company = {
    symbol: "A",
    percentiles: { PE: 0.4, valuationDCF: { upsidePct: 0.7 } },
    raw: { Other: 1 },
    metrics: { valuationDCF: { quality: "ok" }, cashQuality: "good" },
  };

  it("keeps selected metric keys, falls back to the whole object, and caps rows", () => {
    const shaped = shapeHeatmapForAgent(
      { viewId: "v", companies: Array.from({ length: 30 }, () => company), metrics: ["PE"] },
      99,
      { visibleMetrics: ["PE", "valuationDCF"] }
    );
    assert.equal(shaped.companies.length, 25);
    assert.deepEqual(shaped.metrics, ["PE", "valuationDCF"]);
    assert.deepEqual(shaped.companies[0].percentiles, company.percentiles);
    assert.deepEqual(shaped.companies[0].raw, { Other: 1 });
    assert.deepEqual(
      [shaped.companies[0].dcfQuality, shaped.companies[0].cashQuality, shaped.companies[0].name],
      ["ok", "good", null]
    );
    assert.equal(shaped.universeCountBeforeFilter, 30);
  });

  it("reads the nested dbField of a selected metric and defaults the frame", () => {
    const flat = { symbol: "B", percentiles: { "valuationDCF.upsidePct": 0.7, PE: 0.1 } };
    const shaped = shapeHeatmapForAgent({ companies: [flat], metrics: ["ValuationDCF_Upside"] }, 0);
    assert.deepEqual(shaped.companies[0].percentiles, { "valuationDCF.upsidePct": 0.7 });
    assert.deepEqual(shaped.companies[0].raw, {});
    assert.deepEqual(
      [shaped.viewId, shaped.pagination, shaped.completenessFallback, shaped.rankOrder],
      [null, null, false, null]
    );
    assert.deepEqual(shapeHeatmapForAgent(null).companies, []);
  });
});
