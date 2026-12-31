import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { orderRows } from "../../src/trace/ordersView.js";
import { performancePoints } from "../../src/trace/performanceView.js";
import { renderPortfolio } from "../../src/trace/portfolioView.js";

const BUY = {
  side: "BUY",
  status: "filled",
  symbol: "AAA.US",
  at: "2026-12-14T08:00:00.000Z",
};

test("an order shows the broker's fill only when one buy explains the holding", () => {
  const book = { positions: [{ symbol: "AAA.US", qty: 500, avg: 0.65 }] };
  const [one] = orderRows([{ ...BUY, id: "1", qty: 600, price: 0.64 }], book);
  assert.equal(one.filledQty, 500);
  assert.equal(one.filledPrice, 0.65);
  const two = orderRows(
    [
      { ...BUY, id: "1", qty: 600, price: 0.64 },
      { ...BUY, id: "2", qty: 100, price: 0.6 },
    ],
    book
  );
  assert.ok(two.every((row) => row.filledQty == null));
});

test("the line ends at the live account value and today keeps yesterday's money put in", async () => {
  const { todayChange } = await import("../../src/trace/performanceView.js");
  const portfolio = {
    performance: {
      points: [
        { date: "2026-12-29", nav: 1000, growth: 1 },
        { date: "2026-12-30", nav: 1100, growth: 1.1 },
      ],
    },
  };
  const now = new Date(2026, 11, 31, 12);
  const points = performancePoints(portfolio, 1089, now);
  assert.deepEqual(points.at(-1), { at: "2026-12-31T00:00:00.000Z", nav: 1089, invested: 1000 });
  const today = todayChange(points, now);
  assert.ok(Math.abs(today.usd + 11) < 1e-9);
  assert.ok(Math.abs(today.pct + 0.01) < 1e-9);
  assert.deepEqual(performancePoints({}, 5000, now), []);
});

test("the tab ignores another account's figures and folds every section", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "portfolio-view-"));
  fs.writeFileSync(path.join(dir, "transactions.json"), "[]");
  fs.writeFileSync(
    path.join(dir, "portfolio.json"),
    JSON.stringify({
      accountId: "OTHER",
      holdings: { bySymbol: { "AAA.US": { dailyPnl: 77.77 } } },
    })
  );
  const html = renderPortfolio(dir, {
    source: { accountId: "MINE" },
    positions: [
      {
        symbol: "AAA.US",
        qty: 1,
        avg: 10,
        last: 9,
        marketValue: 9,
        unrealizedPnl: -1,
      },
    ],
  });
  assert.equal(html.includes("77.77"), false);
  assert.ok(html.includes('<span class="down">-1.00</span>'));
  assert.equal(html.match(/data-fold=/g).length, 3);
});

test("money put in is the value change the day's return does not explain", async () => {
  const { moneyPutIn } = await import("../../src/trace/performanceView.js");
  // Khen's IBKR series, 2026-12-08 to 12-17 and 12-31 (account value, time-weighted growth).
  const daily = [
    { nav: 13, growth: 1 },
    { nav: 3037, growth: 1 },
    { nav: 2966.7, growth: 0.976851 },
    { nav: 2915.22, growth: 0.9599 },
    { nav: 7985.58, growth: 0.952193 },
    { nav: 8024.73, growth: 0.956861 },
  ];
  const invested = moneyPutIn(daily);
  assert.equal(invested[0], 13);
  assert.equal(invested[1], 3037);
  assert.ok(Math.abs(invested[2] - 3037) < 0.01);
  assert.ok(Math.abs(invested[4] - invested[3] - (7985.58 - 2915.22 * (0.952193 / 0.9599))) < 1e-6);
  assert.ok(Math.abs(invested[5] - invested[4]) < 0.01);
  assert.deepEqual(
    moneyPutIn([
      { nav: 1, growth: 1 },
      { nav: null, growth: 1 },
      { nav: 2, growth: 1 },
    ]),
    [1, null, null]
  );
});
