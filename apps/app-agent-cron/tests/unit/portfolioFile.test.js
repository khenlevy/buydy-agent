import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  joinPerformance,
  lastExDividend,
  readPortfolio,
  refreshPortfolio,
} from "../../src/portfolioFile.js";
import { readTransactions, upsertTransaction } from "../../src/transactionsFile.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "portfolio-"));
const later = (minutes) => new Date(Date.UTC(2026, 11, 31, 12, minutes));

test("the performance call is spaced an hour apart, even after a failure or a restart", async () => {
  const dir = tmp();
  let calls = 0;
  const broker = {
    async getPerformanceHistory() {
      calls += 1;
      if (calls === 1) throw new Error("gateway down");
      return [{ date: "2026-12-31", nav: 10, growth: 1 }];
    },
  };
  await refreshPortfolio({ broker, dir, now: later(0) });
  await refreshPortfolio({ broker, dir, now: later(20) });
  assert.equal(calls, 1);
  await refreshPortfolio({ broker, dir, now: later(61) });
  assert.equal(calls, 2);
  assert.equal(readPortfolio(dir).performance.points.length, 1);
});

test("holdings and dividends are stored by symbol", async () => {
  const dir = tmp();
  await refreshPortfolio({
    broker: {
      getPositions: async () => [{ symbol: "AAA.US", quantity: 1 }],
      getHoldingReadings: async () => ({ "AAA.US": { changePct: 0.01 } }),
    },
    dataProvider: {
      getCompanyDeepDive: async () => ({
        companies: [{ dividends: { history: [{ date: "2026-05-01T00:00:00.000Z" }] } }],
      }),
    },
    dir,
    now: later(0),
  });
  const stored = readPortfolio(dir);
  assert.equal(stored.holdings.bySymbol["AAA.US"].changePct, 0.01);
  assert.equal(stored.dividends.bySymbol["AAA.US"].lastExDate, "2026-05-01");
});

test("days older than IBKR's year are kept and the growth continues", () => {
  const joined = joinPerformance(
    [
      { date: "2026-01-01", nav: 1, growth: 1 },
      { date: "2026-01-02", nav: 1, growth: 1.1 },
    ],
    [
      { date: "2026-01-02", nav: 1, growth: 1 },
      { date: "2026-01-03", nav: 1, growth: 1.2 },
    ]
  );
  assert.deepEqual(
    joined.map((row) => row.growth.toFixed(2)),
    ["1.00", "1.10", "1.32"]
  );
});

test("a dividend that has not gone ex yet is not the last one", () => {
  const history = [{ date: "2027-02-01" }, { date: "2026-08-01" }, { date: "2025-08-01" }];
  assert.equal(lastExDividend(history, later(0)), "2026-08-01");
  assert.equal(lastExDividend([], later(0)), null);
});

test("refused attempts never push a real order out of the file", () => {
  const dir = tmp();
  fs.writeFileSync(
    path.join(dir, "transactions.json"),
    JSON.stringify([
      ...Array.from({ length: 450 }, (_, i) => ({
        id: `r${i}`,
        status: "refused",
      })),
      { id: "real", status: "filled" },
    ])
  );
  upsertTransaction({ id: "new", status: "working", symbol: "AAA.US" }, dir);
  const rows = readTransactions(dir);
  assert.equal(rows.length, 402);
  assert.ok(rows.some((row) => row.id === "real"));
});

test("a bare ticker from the broker takes the book's symbol, by conid or a unique ticker", async () => {
  const { withBookSymbols } = await import("../../src/portfolioFile.js");
  const book = [
    { symbol: "TKA1.VI", conid: 11 },
    { symbol: "RAND.AS" },
    { symbol: "ABC.US" },
    { symbol: "ABC.TO" },
  ];
  const out = withBookSymbols(
    [
      { symbol: "TKA", conid: 11 },
      { symbol: "RAND", conid: 22 },
      { symbol: "ABC", conid: 33 },
      { symbol: "DNO.OL", conid: 44 },
    ],
    book
  );
  assert.deepEqual(
    out.map((row) => row.symbol),
    ["TKA1.VI", "RAND.AS", "ABC", "DNO.OL"]
  );
});

test("holdings are stored under the book's symbols", async () => {
  const dir = tmp();
  fs.writeFileSync(
    path.join(dir, "book.json"),
    JSON.stringify({ positions: [{ symbol: "PROX.BR", conid: 7 }] })
  );
  await refreshPortfolio({
    broker: {
      getPositions: async () => [{ symbol: "PROX", conid: 7, quantity: 1 }],
      getHoldingReadings: async (rows) =>
        Object.fromEntries(rows.map((row) => [row.symbol, { changePct: 0.01 }])),
    },
    dir,
    now: later(0),
  });
  assert.deepEqual(Object.keys(readPortfolio(dir).holdings.bySymbol), ["PROX.BR"]);
});
