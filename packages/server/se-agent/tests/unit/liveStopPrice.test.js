import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateHoldingHealth } from "../../src/decisions/portfolioManager.js";

const NOW = new Date("2026-12-18T01:00:00.000Z");
const KRW = 0.00068;

/** 081660.KO on 2026-12-17: stored close $22.48, stop $22.35. */
function health({ position = {}, stored = 22.48, metrics = {}, thesis = {} } = {}) {
  return evaluateHoldingHealth({
    position: { symbol: "081660.KO", quantity: 40, currency: "KRW", fxToUsd: KRW, ...position },
    company: {
      metrics: {
        valuationDCF: {
          quality: "HIGH",
          upsidePct: 0.9,
          fairValue: stored * 1.9,
          metadata: {
            currency: "USD",
            priceCurrency: "KRW",
            statementCurrency: "KRW",
            fxRate: KRW,
            quoteFxToUsd: KRW,
          },
        },
        cashQuality: { quality: "HIGH", cashRoe: 0.2, cfoToNetIncome: 1, fcfConversion: 1 },
        ...metrics,
      },
    },
    thesis: {
      payload: { plannedStopLoss: 22.35, plannedTakeProfit: 40, upsidePct: 0.9, ...thesis },
    },
    now: NOW,
  });
}

describe("stop and target on the broker's live price", () => {
  it("sells when the live price is under the stop and the stored close is above it", () => {
    const out = health({ position: { nativeMarketPrice: 21.77 / KRW, marketPrice: 21.77 } });
    assert.equal(out.action, "SELL");
    assert.deepEqual(out.reasons, ["stop_loss_breached"]);
    assert.equal(out.priceSource, "broker");
    assert.ok(Math.abs(out.limitPrice - 21.77) < 1e-9);
    assert.ok(Math.abs(out.referencePrice - 21.77) < 1e-9);
    assert.ok(Math.abs(out.nativeLimitPrice - 21.77 / KRW) < 1e-6);
  });

  it("takes profit on the live price", () => {
    const out = health({
      position: { nativeMarketPrice: 26 / KRW },
      thesis: { plannedTakeProfit: 25 },
    });
    assert.deepEqual(out.reasons, ["take_profit_reached"]);
  });

  it("uses the stored close when there is no live price", () => {
    const out = health();
    assert.equal(out.action, "HOLD");
    assert.equal(out.priceSource, "stored");
    assert.ok(Math.abs(out.checkedPrice - 22.48) < 1e-9);
  });

  it("uses the stored close when the live price is over 30% away, and says so", () => {
    const out = health({ position: { nativeMarketPrice: 2.2 / KRW } });
    assert.equal(out.action, "HOLD");
    assert.equal(out.priceSource, "stored");
    assert.ok(Math.abs(out.rejectedLivePrice - 2.2) < 1e-9);
  });

  it("does not read a foreign price without its rate as dollars", () => {
    const out = health({
      position: { nativeMarketPrice: 21.77, fxToUsd: null, marketPrice: 21.77 },
    });
    assert.equal(out.priceSource, "stored");
    assert.equal(out.action, "HOLD");
  });
});

describe("cash quality from an old statement", () => {
  const LOW = { quality: "LOW", cashRoe: -0.1, cfoToNetIncome: -1, fcfConversion: -1 };

  it("sells on a current one and holds on one over 18 months old", () => {
    const fresh = health({ metrics: { cashQuality: { ...LOW, sourceAsOf: "2026-06-30" } } });
    assert.ok(fresh.reasons.includes("cash_quality_broken"));
    const stale = health({ metrics: { cashQuality: { ...LOW, sourceAsOf: "2025-03-31" } } });
    assert.equal(stale.action, "HOLD");
  });
});
