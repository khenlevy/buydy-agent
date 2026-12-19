import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buyBarPreGate, clearsBuyQualityBar } from "../../src/index.js";

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

function row(sourceAsOf, quality = "HIGH", ratio = 0.5) {
  return {
    symbol: "AAA.US",
    type: "stock",
    dcfQuality: "HIGH",
    upsidePct: 0.8,
    signs: { CashROECurrent: 0.5, CfoToNetIncomeCurrent: 1, FCFConversionCurrent: 1 },
    cashQuality: {
      quality,
      cashRoe: ratio,
      cfoToNetIncome: ratio,
      fcfConversion: ratio,
      sourceAsOf,
    },
  };
}

describe("cash quality from a statement over 18 months old", () => {
  it("does not clear the buy bar", () => {
    assert.equal(clearsBuyQualityBar(row(daysAgo(100))), true);
    assert.equal(clearsBuyQualityBar(row(daysAgo(700))), false);
  });

  it("is missing, not a failure, at the case gate", () => {
    assert.equal(buyBarPreGate(row(daysAgo(100), "LOW", -1)).reason, "CASH_QUALITY_LOW");
    const stale = buyBarPreGate(row(daysAgo(700), "LOW", -1));
    assert.deepEqual([stale.admit, stale.status], [false, null]);
  });
});
