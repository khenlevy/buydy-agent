import assert from "node:assert/strict";
import test from "node:test";
import { realizedPnl } from "../../src/decisions/portfolio/portfolioCalc.js";

test("realized P&L matches sells to the oldest buys, and is zero without a sale", () => {
  assert.equal(
    realizedPnl([
      { side: "BUY", qty: 10, price: 10, at: "2026-12-13T15:00:00.000Z" },
      { side: "SELL", qty: 4, price: 12, at: "2026-12-14T15:00:00.000Z" },
    ]),
    8
  );
  assert.equal(realizedPnl([{ side: "BUY", qty: 10, price: 10 }]), 0);
});
