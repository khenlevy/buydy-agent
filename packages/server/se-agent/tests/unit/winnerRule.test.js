import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateHoldingHealth } from "../../src/decisions/portfolioManager.js";
import { saveRatchetedStop } from "../../src/decisions/openMarket/sellOrder.js";
import { winnerRule } from "../../src/decisions/portfolio/winnerRule.js";
import { withCloseBenchmarks } from "../../src/decisions/transactions.js";

const NOW = new Date("2027-01-04T15:00:00.000Z");
const ENFORCE = {
  trailingExit: "enforce",
  trailActivatePct: 12,
  trailAtrMult: 1.5,
};

/** Bought at 100 with a fair value of 150. */
function thesis(extra = {}) {
  return {
    entryPrice: 100,
    upsidePct: 0.5,
    entryFairValue: 150,
    plannedStopLoss: 90,
    ...extra,
  };
}

function rule(input = {}, settings = ENFORCE) {
  const payload = input.thesisPayload || thesis();
  return winnerRule(
    {
      entryPrice: 100,
      atr: 2,
      fairValue: 150,
      now: NOW,
      ...input,
      thesisPayload: payload,
    },
    settings
  );
}

describe("winnerRule", () => {
  it("does nothing unless it is enforced", () => {
    assert.equal(rule({ price: 115 }, { ...ENFORCE, trailingExit: "shadow" }), null);
    assert.equal(rule({ price: 115 }, null), null);
  });

  it("keeps a winner while the fair value holds, and not when it was cut or is unknown", () => {
    assert.equal(rule({ price: 115 }).keepsWinner, true);
    assert.equal(rule({ price: 115, fairValue: 143 }).keepsWinner, true);
    assert.equal(rule({ price: 115, fairValue: 140 }).keepsWinner, false);
    assert.equal(rule({ price: 115, fairValue: null }).keepsWinner, false);
    assert.equal(rule({ price: 99 }).keepsWinner, false);
  });

  it("reads the entry fair value from the entry price and upside when it was not stored", () => {
    const old = { entryPrice: 100, upsidePct: 0.5 };
    assert.equal(rule({ price: 115, thesisPayload: old }).keepsWinner, true);
    const bare = { entryPrice: 100 };
    assert.equal(rule({ price: 115, thesisPayload: bare }).keepsWinner, false);
  });

  it("arms at 12% and sells 1.5 daily ranges under the peak", () => {
    assert.equal(rule({ price: 111 }).trailStop, null);
    const peak = rule({ price: 120 });
    assert.equal(peak.trailStop, 117);
    assert.equal(peak.trailHit, false);
    assert.equal(peak.save.highWaterPrice, 120);
    const after = thesis(peak.save);
    assert.equal(rule({ price: 117.5, thesisPayload: after }).trailHit, false);
    assert.equal(rule({ price: 117, thesisPayload: after }).trailHit, true);
  });

  it("never lowers the trail, and writes nothing when nothing moved", () => {
    const after = thesis({
      highWaterPrice: 120,
      trailingStop: 117,
      trailingActive: true,
    });
    const wide = rule({ price: 118, atr: 6, thesisPayload: after });
    assert.equal(wide.trailStop, 117);
    assert.equal(wide.save, null);
  });

  it("leaves a stock at or under its cost to the first stop", () => {
    const after = thesis({ highWaterPrice: 120, trailingStop: 117 });
    assert.equal(rule({ price: 98, thesisPayload: after }).trailHit, false);
  });

  it("measures profit on the average cost after a top-up, unless its unit is in doubt", () => {
    assert.equal(rule({ price: 105, position: { avgPrice: 107 } }).keepsWinner, false);
    assert.equal(rule({ price: 105, position: { avgPrice: 1.07 } }).keepsWinner, true);
  });

  it("applies a split once", () => {
    const before = thesis({ highWaterPrice: 120, trailingStop: 117 });
    const split = { entryPrice: 50, fairValue: 75, atr: 1, splitFactor: 0.5 };
    const held = rule({ ...split, price: 59, thesisPayload: before });
    assert.equal(held.trailStop, 58.5);
    assert.equal(held.trailHit, false);
    const higher = rule({ ...split, price: 62, thesisPayload: before });
    assert.equal(higher.save.highWaterPrice, 124);
    assert.equal(higher.save.trailingStop, 121);
  });
});

describe("evaluateHoldingHealth with winners running", () => {
  const company = (price, fairValue, extra = {}) => ({
    symbol: "AAA.US",
    listing: { exchange: "US", currency: "USD" },
    metrics: {
      LastClose: price,
      valuationDCF: {
        quality: "HIGH",
        upsidePct: fairValue / price - 1,
        fairValue,
      },
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.2,
        cfoToNetIncome: 1,
        fcfConversion: 0.8,
      },
      ...extra,
    },
    technicals: { atr14: 2, "50DayMA": price },
  });
  const stopOrder = {
    symbol: "AAA.US",
    side: "SELL",
    orderType: "STP",
    tif: "GTC",
    orderId: "7",
  };
  const check = (price, options = {}) =>
    evaluateHoldingHealth({
      position: {
        symbol: "AAA.US",
        quantity: 10,
        marketPrice: price,
        currency: "USD",
      },
      company: company(options.stored ?? price, options.fairValue ?? 150, options.metrics),
      thesis: { payload: thesis(options.thesis) },
      openOrders: options.openOrders || [],
      strategy: options.strategy === undefined ? ENFORCE : options.strategy,
      now: NOW,
    });

  it("sells at 113 under the old rule and holds under the new one", () => {
    const old = check(113, { strategy: null });
    assert.equal(old.action, "SELL");
    assert.deepEqual(old.reasons, ["upside_below_maintenance_floor"]);
    const now = check(113);
    assert.equal(now.action, "HOLD");
    assert.deepEqual(now.skippedExitReasons, ["upside_below_maintenance_floor"]);
    assert.ok(now.reasons.includes("winner_kept"));
    assert.equal(now.winnerSave.highWaterPrice, 113);
  });

  it("still sells a winner whose fair value was cut or whose business weakened", () => {
    assert.ok(check(113, { fairValue: 140 }).reasons.includes("upside_below_maintenance_floor"));
    const weak = { cashQuality: { quality: "LOW", cashRoe: -0.1 } };
    assert.ok(check(113, { metrics: weak }).reasons.includes("cash_quality_broken"));
  });

  it("sells on the trail at the live price even while a broker stop protects the shares", () => {
    const sold = check(116, {
      stored: 119,
      thesis: { highWaterPrice: 120, trailingStop: 117, trailingActive: true },
      openOrders: [stopOrder],
    });
    assert.equal(sold.brokerProtected, true);
    assert.equal(sold.action, "SELL");
    assert.deepEqual(sold.reasons, ["trailing_stop_breached"]);
    assert.equal(sold.limitPrice, 116);
    assert.deepEqual(sold.cancelOrderIds, ["7"]);
  });
});

describe("withCloseBenchmarks", () => {
  const closed = (symbol, excess) => ({
    buydySymbol: symbol,
    benchmarkAttribution: {
      benchmarks: { global: { returnPct: 1, excessReturnPct: excess } },
    },
  });
  const rows = [
    { id: "3", side: "BUY", symbol: "A.US", status: "filled" },
    {
      id: "2",
      side: "SELL",
      symbol: "A.US",
      status: "filled",
      excessReturnPct: null,
    },
    {
      id: "1",
      side: "SELL",
      symbol: "A.US",
      status: "filled",
      excessReturnPct: null,
    },
  ];

  it("writes the newest sale only, once", () => {
    const next = withCloseBenchmarks(rows, [closed("A.US", 2.5)]);
    assert.equal(next[1].excessReturnPct, 2.5);
    assert.equal(next[1].benchmarkReturnPct, 1);
    assert.equal(next[2].excessReturnPct, null);
    assert.equal(withCloseBenchmarks(next, [closed("A.US", 9)]), next);
  });

  it("leaves the rows alone when the close has no verified number", () => {
    assert.equal(withCloseBenchmarks(rows, [closed("A.US", null), closed("B.US", 1)]), rows);
  });
});

describe("saveRatchetedStop with a new peak", () => {
  const health = { stopMoved: false, plannedStopLoss: 90, winnerSave: { highWaterPrice: 113 } };
  const save = async (status) => {
    const saved = [];
    const input = { saveThesis: async (row) => saved.push(row) };
    const payload = { status, entryPrice: 100, entryAt: NOW.toISOString() };
    await saveRatchetedStop(input, { symbol: "AAA.US", health, thesis: { payload } });
    return saved;
  };

  it("writes the peak on an open thesis and leaves the stop as stored", async () => {
    const [row] = await save("open");
    assert.equal(row.highWaterPrice, 113);
    assert.equal("plannedStopLoss" in row, false);
  });

  it("writes nothing while an exit is still in flight", async () => {
    assert.deepEqual(await save("invalidated"), []);
  });
});
