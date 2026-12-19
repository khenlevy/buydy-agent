import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COMPOSITE_GROUPS,
  COMPOSITE_MIN_INDUSTRY_PEERS,
  compositeRankPaths,
  computeCompositeScore,
  scoreCompositeGroup,
} from "../../src/index.js";

const group = (id) => COMPOSITE_GROUPS.find((g) => g.id === id);

/** Every general path at one rank, on every level. */
function flatRanks(rank) {
  const paths = compositeRankPaths();
  const at = (list) => Object.fromEntries(list.map((p) => [p, rank]));
  return { industry: at(paths.industry), sector: at(paths.sector), universe: at(paths.universe) };
}

test("a lower-is-better metric scores one minus its rank", () => {
  const value = group("value");
  const ranks = {
    industry: {
      EvToEbitdaCurrent: 0.1, // cheap multiple -> 0.9
      PriceToEarningsCurrent: 0.2, // -> 0.8
      FCFYieldCurrent: 0.7,
      "valuationLynch.upsidePct": 0.6,
      "valuationDCF.upsidePct": 0.9,
    },
  };
  const out = scoreCompositeGroup(value, ranks, 40);
  assert.equal(out.level, "industry");
  assert.equal(out.present, 5);
  assert.equal(out.score, Math.round(((0.9 + 0.8 + 0.7 + 0.6 + 0.9) / 5) * 1e4) / 1e4);
});

test("an industry under the minimum peer count reads the sector rank", () => {
  const value = group("value");
  const ranks = {
    industry: { FCFYieldCurrent: 1, EvToEbitdaCurrent: 0, PriceToEarningsCurrent: 0 },
    sector: { FCFYieldCurrent: 0.5, EvToEbitdaCurrent: 0.5, PriceToEarningsCurrent: 0.5 },
  };
  const small = scoreCompositeGroup(value, ranks, COMPOSITE_MIN_INDUSTRY_PEERS - 1);
  assert.equal(small.level, "sector");
  assert.equal(small.score, 0.5);
  const big = scoreCompositeGroup(value, ranks, COMPOSITE_MIN_INDUSTRY_PEERS);
  assert.equal(big.level, "industry");
  assert.equal(big.score, 1);
  assert.equal(scoreCompositeGroup(value, ranks, null).level, "sector");
});

test("a group with fewer than half its metrics present is null", () => {
  const value = group("value"); // 5 metrics: 2 present is under half, 3 is not
  const two = { industry: { FCFYieldCurrent: 0.5, EvToEbitdaCurrent: 0.5 } };
  assert.equal(scoreCompositeGroup(value, two, 50).score, null);
  const three = { industry: { ...two.industry, PriceToEarningsCurrent: 0.5 } };
  assert.equal(scoreCompositeGroup(value, three, 50).score, 0.5);
});

test("ranks outside 0-1 or not finite are ignored", () => {
  const value = group("value");
  const ranks = {
    industry: {
      FCFYieldCurrent: 1.5,
      EvToEbitdaCurrent: "x",
      PriceToEarningsCurrent: null,
      "valuationDCF.upsidePct": 0.8,
    },
  };
  assert.equal(scoreCompositeGroup(value, ranks, 50).present, 1);
});

test("balance sheet reads the sector rank and price reads the universe rank", () => {
  const ranks = flatRanks(0.5);
  ranks.industry.NetDebtToEBITDACurrent = 0; // must be ignored by the sector group
  const out = computeCompositeScore({ ranks, industryPeers: 50 });
  assert.equal(out.detail.balanceSheet.level, "sector");
  assert.equal(out.detail.priceDislocation.level, "universe");
  assert.equal(out.groups.balanceSheet, 0.5);
  assert.equal(out.score, 50);
});

test("the composite is the mean of the groups on a 0-100 scale", () => {
  const out = computeCompositeScore({ ranks: flatRanks(1), industryPeers: 50 });
  // Every rank is 1: higher-is-better metrics score 1, lower-is-better score 0.
  for (const g of COMPOSITE_GROUPS) {
    const ups = g.metrics.filter((m) => m.higherIsBetter).length;
    assert.equal(out.groups[g.id], Math.round((ups / g.metrics.length) * 1e4) / 1e4, g.id);
  }
  const mean = Object.values(out.groups).reduce((a, b) => a + b, 0) / COMPOSITE_GROUPS.length;
  assert.equal(out.score, Math.round(mean * 100 * 100) / 100);
  assert.equal(out.reason, null);
  assert.equal(out.set, "general");
});

test("one null group leaves a composite; two null groups make it null", () => {
  const ranks = flatRanks(0.5);
  ranks.universe = {};
  const one = computeCompositeScore({ ranks, industryPeers: 50 });
  assert.equal(one.groups.priceDislocation, null);
  assert.equal(one.score, 50);
  const paths = compositeRankPaths();
  for (const p of [
    "EBITDAGrowth1Y",
    "EBITMarginChange1Y",
    "FCFMarginChange1Y",
    "DividendGrowth3Y",
  ]) {
    delete ranks.industry[p];
    delete ranks.sector[p];
  }
  assert.ok(paths.industry.includes("PriceToEarningsChange3M"));
  const two = computeCompositeScore({ ranks, industryPeers: 50 });
  assert.equal(two.groups.trend, null);
  assert.equal(two.score, null);
  assert.equal(two.reason, "too_few_groups");
});

test("financials score on their own set and are null without a value reading", () => {
  const ranks = flatRanks(0.8);
  for (const level of ["industry", "sector"]) {
    delete ranks[level].PriceToBookCurrent;
    delete ranks[level].CostToIncomeCurrent;
  }
  const today = computeCompositeScore({ ranks, industryPeers: 50, financial: true });
  assert.equal(today.set, "financial");
  assert.equal(today.groups.value, null);
  assert.equal(today.score, null);
  assert.equal(today.reason, "financial_value_missing");

  ranks.industry.PriceToBookCurrent = 0.2;
  ranks.industry.CostToIncomeCurrent = 0.3;
  const later = computeCompositeScore({ ranks, industryPeers: 50, financial: true });
  // value 1 - 0.2, quality (0.8 + (1 - 0.3)) / 2, trend 0.8
  assert.equal(later.score, Math.round(((0.8 + 0.75 + 0.8) / 3) * 100 * 100) / 100);
});

test("rank paths list each level once", () => {
  const paths = compositeRankPaths();
  assert.ok(paths.universe.includes("PlungeDislocationScore"));
  assert.ok(!paths.industry.includes("PlungeDislocationScore"));
  assert.ok(paths.industry.includes("valuationDCF.upsidePct"));
  assert.equal(new Set(paths.industry).size, paths.industry.length);
});
