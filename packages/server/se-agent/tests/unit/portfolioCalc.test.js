import assert from "node:assert/strict";
import test from "node:test";
import { dailyBook, realizedPnl } from "../../src/decisions/portfolio/portfolioCalc.js";

test("daily book marks earlier days at cost and the latest day at account value minus cash", () => {
  const book = dailyBook({
    positions: [
      { symbol: "AAA.US", qty: 10, avg: 10 },
      { symbol: "BBB.US", qty: 5, avg: 20 },
    ],
    fills: [
      { status: "filled", side: "BUY", symbol: "AAA.US", qty: 10, price: 10, at: "2026-12-13T15:00:00.000Z" },
      { status: "filled", side: "BUY", symbol: "BBB.US", qty: 5, price: 20, at: "2026-12-14T15:00:00.000Z" },
      { status: "refused", side: "BUY", symbol: "AAA.US", qty: 1, price: 10, at: "2026-12-14T16:00:00.000Z" },
    ],
    nav: 280,
    cash: 100,
  });
  assert.equal(book.cost, 200);
  assert.equal(book.market, 180);
  assert.equal(book.change, -0.1);
  assert.equal(book.points[0].change, 0);
  assert.equal(book.points[1].change, -0.1);
  assert.equal(book.points[1].value, 180);
  assert.equal(
    realizedPnl([
      { side: "BUY", qty: 10, price: 10, at: "2026-12-13T15:00:00.000Z" },
      { side: "SELL", qty: 4, price: 12, at: "2026-12-14T15:00:00.000Z" },
    ]),
    8
  );
  assert.equal(realizedPnl([{ side: "BUY", qty: 10, price: 10 }]), 0);
});
