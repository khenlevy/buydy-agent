import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateMidRankPercentile } from "../../src/metrics/midRankPercentile.js";
import {
  etfDuelVector,
  etfLiquidEligible,
  etfOpportunityScore,
  orientedLabelPct,
  scoreSymbolInLabel,
} from "../../src/metrics/etfOpportunityScore.js";

describe("etf opportunity score", () => {
  it("orients a deep drawdown and a down week above the raw mid-rank", () => {
    const drawdowns = [-0.2, -0.05, 0];
    const deepRaw = calculateMidRankPercentile(-0.2, drawdowns);
    const flatRaw = calculateMidRankPercentile(0, drawdowns);
    assert.ok(deepRaw < flatRaw);
    assert.equal(orientedLabelPct(-0.2, drawdowns, true), 1 - deepRaw);
    assert.ok(orientedLabelPct(-0.2, drawdowns, true) > orientedLabelPct(0, drawdowns, true));

    const weeks = [-0.08, -0.01, 0.03];
    const downRaw = calculateMidRankPercentile(-0.08, weeks);
    assert.ok(downRaw < calculateMidRankPercentile(0.03, weeks));
    assert.equal(orientedLabelPct(-0.08, weeks, true), 1 - downRaw);
    assert.ok(orientedLabelPct(-0.08, weeks, true) > orientedLabelPct(0.03, weeks, true));
  });

  it("gives a low expense ratio a higher oriented rank than a high one", () => {
    const expenses = [0.001, 0.004, 0.02];
    const wideRaw = calculateMidRankPercentile(0.02, expenses);
    const tightRaw = calculateMidRankPercentile(0.001, expenses);
    assert.ok(wideRaw > tightRaw);
    assert.equal(orientedLabelPct(0.02, expenses, true), 1 - wideRaw);
    assert.ok(orientedLabelPct(0.001, expenses, true) > orientedLabelPct(0.02, expenses, true));
  });

  it("renormalizes five inputs and returns null when only four exist", () => {
    const parts = [
      { weight: 0.25, value: 0.8 },
      { weight: 0.2, value: 0.6 },
      { weight: 0.2, value: 0.4 },
      { weight: 0.15, value: 0.5 },
      { weight: 0.1, value: 0.2 },
      { weight: 0.1, value: null },
    ];
    const expected = (0.25 * 0.8 + 0.2 * 0.6 + 0.2 * 0.4 + 0.15 * 0.5 + 0.1 * 0.2) / 0.9;
    assert.ok(Math.abs(etfOpportunityScore(parts) - expected) < 1e-12);

    const four = parts.map((part, index) => (index === 4 ? { ...part, value: null } : part));
    assert.equal(etfOpportunityScore(four), null);
  });

  it("ranks the deeper drawdown higher when the other five inputs match", () => {
    const shared = {
      "provider:PriceChange1W": -0.02,
      SORTINO_RATIO: 1.2,
      JENSENS_ALPHA: 0.01,
      CALMAR_RATIO: 0.8,
      TRAILING_TTM_DISTRIBUTION_YIELD: 0.02,
    };
    const rows = {
      DEEP: { ...shared, "provider:DrawdownFrom52WHigh": -0.2 },
      SHALLOW: { ...shared, "provider:DrawdownFrom52WHigh": -0.02 },
    };
    const deep = scoreSymbolInLabel("DEEP", rows);
    const shallow = scoreSymbolInLabel("SHALLOW", rows);
    assert.ok(deep > shallow);
  });

  it("requires a stored average dollar volume of at least 500000", () => {
    assert.equal(etfLiquidEligible(500_000), true);
    assert.equal(etfLiquidEligible(null), false);
    assert.equal(etfLiquidEligible(499_999), false);
  });

  it("matches the Calmar formula and returns null when two inputs are missing", () => {
    const parts = [
      { weight: 0.25, value: 0.8 },
      { weight: 0.2, value: 0.6 },
      { weight: 0.2, value: 0.4 },
      { weight: 0.15, value: 0.5 },
      { weight: 0.1, value: 0.7 },
      { weight: 0.1, value: 0.2 },
    ];
    const expected = 0.25 * 0.8 + 0.2 * 0.6 + 0.2 * 0.4 + 0.15 * 0.5 + 0.1 * 0.7 + 0.1 * 0.2;
    assert.ok(Math.abs(etfOpportunityScore(parts) - expected) < 1e-12);
    const twoMissing = parts.map((part, index) => (index >= 4 ? { ...part, value: null } : part));
    assert.equal(etfOpportunityScore(twoMissing), null);
  });

  it("keeps a missing duel rank in place", () => {
    const vector = etfDuelVector("AAA", {
      AAA: {
        "provider:DrawdownFrom52WHigh": -0.2,
        "provider:PriceChange1W": -0.08,
        SORTINO_RATIO: 1,
        JENSENS_ALPHA: 0.02,
        NET_EXPENSE_RATIO: 0.001,
        TRAILING_TTM_DISTRIBUTION_YIELD: 0.03,
      },
      BBB: {
        "provider:DrawdownFrom52WHigh": 0,
        "provider:PriceChange1W": 0.03,
        SORTINO_RATIO: 0.4,
        NET_EXPENSE_RATIO: 0.02,
        TRAILING_TTM_DISTRIBUTION_YIELD: 0.01,
      },
    });
    assert.equal(vector.length, 6);
    assert.equal(vector[3], null);
    assert.ok(vector[0] > etfDuelVector("BBB", {
      AAA: { "provider:DrawdownFrom52WHigh": -0.2 },
      BBB: { "provider:DrawdownFrom52WHigh": 0 },
    })[0]);
  });
});
