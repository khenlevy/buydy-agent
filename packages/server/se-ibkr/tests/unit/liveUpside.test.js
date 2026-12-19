import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  alignOrderToContractRules,
  reconcileOrderWithMarketSnapshot,
} from "../../src/index.js";

const rules = { increment: 0.01, sizeIncrement: 1 };

function buyAligned(fairValue, limitPrice = 100) {
  return {
    quantity: 10,
    limitPrice,
    stopLossPrice: 90,
    takeProfitPrice: 160,
    fairValue,
    singleLegOnly: false,
    currency: "USD",
  };
}

describe("live upside gate", () => {
  it("refuses an ask that leaves less than 50% upside", () => {
    assert.throws(
      () =>
        reconcileOrderWithMarketSnapshot(
          buyAligned(155),
          { 86: "110", 31: "109" },
          { rules },
          { side: "BUY" }
        ),
      (error) => error.code === "OPENING_GAP_BELOW_BAR"
    );
  });

  it("uses the last trade when the ask is missing", () => {
    assert.throws(
      () =>
        reconcileOrderWithMarketSnapshot(buyAligned(155), { 31: "110" }, { rules }, { side: "BUY" }),
      (error) => error.code === "OPENING_GAP_BELOW_BAR"
    );
  });

  it("caps a buy that still clears 50% at the tighter of 0.5% through the ask and the 50% price", () => {
    const aligned = reconcileOrderWithMarketSnapshot(
      buyAligned(200),
      { 86: "120" },
      { rules },
      { side: "BUY" }
    );
    assert.equal(aligned.snapshotAnchored, true);
    assert.equal(aligned.limitPrice, 120.6);
  });

  it("leaves the stored limit alone when the ask and the last trade are both missing", () => {
    const aligned = reconcileOrderWithMarketSnapshot(
      buyAligned(200),
      { 84: "100" },
      { rules },
      { side: "BUY" }
    );
    assert.equal(aligned.snapshotAnchored, false);
    assert.equal(aligned.limitPrice, 100);
  });

  it("caps a buy at 3% above the last trade when the ask is wider", () => {
    const aligned = reconcileOrderWithMarketSnapshot(
      buyAligned(200),
      { 31: "100", 84: "99", 86: "120" },
      { rules },
      { side: "BUY" }
    );
    assert.equal(aligned.limitPrice, 103);
  });

  it("keeps the 12% chase band when no fair value is on the order", () => {
    assert.throws(
      () =>
        reconcileOrderWithMarketSnapshot(
          { quantity: 10, limitPrice: 100, singleLegOnly: false },
          { 86: "120" },
          { rules },
          { side: "BUY" }
        ),
      (error) => error.code === "IBKR_QUOTE_ABOVE_VALUATION_BAND"
    );
  });
});

describe("GBX contract unit", () => {
  it("turns a GBP native price into pence for a GBX contract", () => {
    const aligned = alignOrderToContractRules(
      {
        buydySymbol: "VOD.LSE",
        side: "BUY",
        quantity: 10,
        priceCurrency: "GBP",
        nativeLimitPrice: 12.5,
        nativeFairValue: 20,
        nativeStopLossPrice: 11,
        limitPrice: 16,
      },
      { currency: "GBX", exchange: "LSE", rules: { increment: 0.1, sizeIncrement: 1 } }
    );
    assert.equal(aligned.limitPrice, 1250);
    assert.equal(aligned.fairValue, 2000);
  });
});
