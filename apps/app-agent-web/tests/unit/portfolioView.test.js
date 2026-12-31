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

test("growth comes only from the broker series, never from account value", () => {
  const nav = [
    { at: "2026-12-16T04:00:00.000Z", value: 3000 },
    { at: "2026-12-16T09:00:00.000Z", value: 8000 },
  ];
  assert.deepEqual(performancePoints({}, nav), [
    { at: "2026-12-16T00:00:00.000Z", nav: 8000, growth: null },
  ]);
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
