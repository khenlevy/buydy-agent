import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  benchmarkWindowReturn,
  buildCloseAttribution,
  excessReturnPct,
  pointOnOrBefore,
} from "../../src/attribution/benchmarkReturn.js";
import { alphaScorecard } from "../../src/attribution/alphaScorecard.js";
import { updateTraderPolicy } from "../../src/policy/updateTraderPolicy.js";

const points = [
  { date: "2026-01-01", value: 100 },
  { date: "2026-01-10", value: 110 },
  { date: "2026-02-01", value: 120 },
];

describe("benchmark return", () => {
  it("uses the last point on or before each date and refuses a long gap", () => {
    assert.equal(pointOnOrBefore(points, "2026-01-12").value, 110);
    assert.equal(pointOnOrBefore(points, "2026-01-20"), null);
    const window = benchmarkWindowReturn(points, "2026-01-02", "2026-01-11");
    assert.equal(Math.round(window.returnPct * 1000) / 1000, 10);
    assert.equal(excessReturnPct(15, 10), 5);
    assert.equal(excessReturnPct(null, 10), null);
  });

  it("leaves attribution null when P&L is unverified", () => {
    const row = buildCloseAttribution({
      realizedPnlUsd: null,
      entryPrice: 10,
      exitPrice: 12,
      entryAt: "2026-01-02",
      exitAt: "2026-01-11",
      globalPoints: points,
    });
    assert.equal(row.reason, "pnl_unverified");
    assert.equal(row.benchmarks.global, null);
    assert.equal(row.tradeReturnPctNative, 20);
  });
});

describe("alpha scorecard and policy stats", () => {
  it("marks a short sample insufficient and does not add skip rules", () => {
    const card = alphaScorecard(
      [
        { excessReturnPct: 2, archetype: "DEEP_VALUE_COMPOUNDER", readings: { FCFYieldCurrent: 0.1 } },
        { excessReturnPct: -1, archetype: "DEEP_VALUE_COMPOUNDER", shadow: "blocked" },
      ],
      ["FCFYieldCurrent"]
    );
    assert.equal(card.terciles[0].insufficient, true);
    assert.equal(card.n, 2);
    const learned = updateTraderPolicy({}, [
      {
        symbol: "AAA.US",
        realizedPnlUsd: 10,
        excessReturnPct: 3,
        archetype: "DEEP_VALUE_COMPOUNDER",
        exitReason: "take profit",
        viewId: "view",
        reasonCodes: [],
      },
    ]);
    assert.equal(learned.policy.rules.length, 0);
    assert.equal(learned.policy.alphaStats.byArchetype.DEEP_VALUE_COMPOUNDER.n, 1);
    assert.equal(learned.policy.alphaStats.byArchetype.DEEP_VALUE_COMPOUNDER.meanExcessPct, 3);
  });
});
