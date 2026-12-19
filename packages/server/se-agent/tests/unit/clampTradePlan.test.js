import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampTradePlan } from "../../src/decisions/clampTradePlan.js";
import { journalGuardLines } from "../../src/journal/agentTraderJournal.js";

describe("clampTradePlan", () => {
  it("clamps a stock stop to the 8-18 percent band and the target to 80 percent of fair value", () => {
    const plan = clampTradePlan({
      entryPrice: 100,
      atr14: 2,
      dcfFairValue: 160,
      analystTargetPrice: 150,
    });
    assert.equal(plan.stopPrice, 92);
    assert.equal(plan.targetPrice, 128);
  });

  it("uses the higher of the 52-week high and 15 percent for an ETF", () => {
    const plan = clampTradePlan({
      entryPrice: 100,
      atr14: 3,
      etf: true,
      week52High: 140,
    });
    assert.equal(plan.stopPrice, 92);
    assert.equal(plan.targetPrice, 140);
  });

  it("returns null when ATR or the target input is missing", () => {
    assert.equal(clampTradePlan({ entryPrice: 100, dcfFairValue: 160 }), null);
    assert.equal(clampTradePlan({ entryPrice: 100, atr14: 2, etf: true }), null);
  });
});

describe("journalGuardLines", () => {
  it("keeps a 30-day stop-out for the symbol and says when there is none", () => {
    const lines = journalGuardLines(
      [
        {
          kind: "outcome",
          buydySymbol: "AAA.US",
          payload: { reason: "stop_loss_breached", industry: "Software" },
        },
        {
          kind: "decision",
          buydySymbol: "BBB.US",
          payload: { reason: "quality_bar", industry: "Software" },
        },
      ],
      { symbol: "AAA.US", industry: "Software" }
    );
    assert.match(lines[0], /stop-out AAA\.US/);
    assert.match(lines[1], /refusal BBB\.US Software/);
    assert.deepEqual(journalGuardLines([], { symbol: "AAA.US" }), [
      "JOURNAL_30D: no stop-out or refusal in 30 days.",
    ]);
  });
});
