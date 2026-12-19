import { test } from "node:test";
import assert from "node:assert/strict";
import { alignOrderToContractRules } from "../../src/safety/alignOrderToContractRules.js";
import { reconcileOrderWithMarketSnapshot } from "../../src/safety/marketSnapshot.js";

// Contract rules read live on 2026-12-17.
const contract = (currency, exchange, increment) => ({
  currency,
  exchange,
  rules: { increment, sizeIncrement: 1, priceMagnifier: 100 },
});
const MONDI = contract("ZAR", "JSE", 1);
const TEVA = contract("ILS", "TASE", 10);
const VODAFONE = contract("GBP", "LSE", 0.05);

const align = (symbol, nativeLimitPrice, priceCurrency, info, side = "BUY") =>
  alignOrderToContractRules(
    { buydySymbol: symbol, side, quantity: 10, nativeLimitPrice, priceCurrency },
    info
  );

test("orders go out in the cents, pence or agorot IBKR quotes", () => {
  assert.equal(align("MNP.JSE", 15756, "ZAC", MONDI).limitPrice, 15756);
  assert.equal(align("MNP.JSE", 157.56, "ZAR", MONDI).limitPrice, 15756);
  assert.equal(align("TEVA.TA", 13130, "ILA", TEVA).limitPrice, 13130);
  assert.equal(align("TEVA.TA", 131.3, "ILS", TEVA).limitPrice, 13130);
  assert.equal(align("VOD.LSE", 123, "GBX", VODAFONE).limitPrice, 123);
  assert.equal(align("VOD.LSE", 1.23, "GBP", VODAFONE).limitPrice, 123);
});

test("a limit 100 times off the quote is refused for buys and sells", () => {
  const snapshot = { 31: "15756.00", 84: "15609.00" };
  for (const side of ["BUY", "SELL"]) {
    const wrong = align("MNP.JSE", 15756, "ZAR", MONDI, side);
    assert.throws(() => reconcileOrderWithMarketSnapshot(wrong, snapshot, MONDI, { side }), {
      code: "IBKR_QUOTE_SPLIT_MISMATCH",
    });
  }
});

test("without a quote a buy waits where the unit can be wrong, and an exit does not", () => {
  const order = align("TEVA.TA", 13130, "ILA", TEVA);
  for (const snapshot of [null, { conid: 160213127 }]) {
    assert.throws(() => reconcileOrderWithMarketSnapshot(order, snapshot, TEVA, { side: "BUY" }), {
      code: "IBKR_PRICE_UNIT_UNCONFIRMED",
    });
    const exit = reconcileOrderWithMarketSnapshot(order, snapshot, TEVA, { side: "SELL" });
    assert.equal(exit.limitPrice, 13130);
  }
  const euro = { currency: "EUR", exchange: "SBF", rules: { increment: 0.01, sizeIncrement: 1 } };
  const plain = align("TFI.PA", 8.5, "EUR", euro);
  assert.equal(
    reconcileOrderWithMarketSnapshot(plain, null, euro, { side: "BUY" }).limitPrice,
    8.5
  );
});
