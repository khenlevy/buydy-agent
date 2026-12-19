import { test } from "node:test";
import assert from "node:assert/strict";
import { buyBarPreGate, isIbkrUnlistedLine } from "../../src/index.js";

test("lines IBKR does not list stay out of research", () => {
  for (const symbol of ["NIKE34.SA", "l1ul34.sa", "0DNW.LSE"]) {
    assert.equal(isIbkrUnlistedLine(symbol), true, symbol);
  }
  for (const symbol of ["VALE3.SA", "PETR4.SA", "VOD.LSE", "NIKE34.F", "NKE.US", ""]) {
    assert.equal(isIbkrUnlistedLine(symbol), false, symbol);
  }
  assert.equal(buyBarPreGate({ symbol: "NIKE34.SA" }).reason, "BRAZIL_RECEIPT_UNLISTED");
});
