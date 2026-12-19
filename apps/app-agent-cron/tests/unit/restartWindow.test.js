import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateRestartWindow,
  nextAllClosedAt,
  openStockExchanges,
} from "../../src/restartWindow.js";

const emptyBook = { updatedAt: "x", positions: [], orders: [] };

test("restart window uses every market, not one: Asia, Europe and the Americas each count", () => {
  // Thu 2026-12-10, times in UTC.
  assert.ok(openStockExchanges(new Date("2026-12-10T02:00:00Z")).includes("HK"));
  assert.ok(openStockExchanges(new Date("2026-12-10T10:00:00Z")).includes("JSE"));
  assert.ok(openStockExchanges(new Date("2026-12-10T10:00:00Z")).includes("LSE"));
  assert.ok(openStockExchanges(new Date("2026-12-10T17:00:00Z")).includes("US"));
  assert.deepEqual(openStockExchanges(new Date("2026-12-10T22:00:00Z")), []);
});

test("next all-closed moment is found across markets", () => {
  const at = new Date("2026-12-10T10:00:00Z");
  const quiet = nextAllClosedAt(at);
  assert.ok(quiet && quiet > at);
  assert.deepEqual(openStockExchanges(quiet), []);
});

test("working orders or an order sent within the intent TTL block a restart", () => {
  const at = new Date("2026-12-10T03:00:00Z");
  const working = evaluateRestartWindow({
    book: { ...emptyBook, orders: [{ symbol: "0700.HK", side: "BUY" }] },
    at,
  });
  assert.equal(working.safe, false);
  assert.deepEqual(working.blockers, ["working_orders"]);
  const inFlight = evaluateRestartWindow({
    book: emptyBook,
    recentOrderEvents: [{ time: "2026-12-10T02:55:00Z", symbol: "WOR.AU" }],
    at,
  });
  assert.deepEqual(inFlight.blockers, ["order_in_flight"]);
  const settledFill = evaluateRestartWindow({
    book: {
      updatedAt: "2026-12-10T02:58:00Z",
      positions: [{ symbol: "WOR.AU", qty: 56 }],
      orders: [],
    },
    recentOrderEvents: [{ time: "2026-12-10T02:55:00Z", symbol: "WOR.AU", side: "BUY" }],
    at,
  });
  assert.equal(settledFill.safe, true);
  assert.deepEqual(settledFill.blockers, []);
  assert.equal(evaluateRestartWindow({ book: null, at }).safe, false);
});

test("a held name whose market is in session is advisory, on any exchange", () => {
  const at = new Date("2026-12-10T10:00:00Z");
  const r = evaluateRestartWindow({
    book: { ...emptyBook, positions: [{ symbol: "SOL.JSE" }, { symbol: "WOR.AU" }] },
    at,
  });
  assert.equal(r.safe, true);
  assert.deepEqual(r.heldInSession, ["SOL.JSE (JSE)"]);
  assert.match(r.advice, /quiet window/);
});
