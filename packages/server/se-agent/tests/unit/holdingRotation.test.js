import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addTradingDays,
  clampTradePlan,
  dueHorizons,
  evaluateHoldingHealth,
  executeOpenMarketBuy,
  forwardEdge,
  pickRotation,
  scoreOutcome,
  summarizeShadow,
  trailShadow,
  trendScore,
  usdAtr,
} from "../../src/index.js";
import { tradePlanInput } from "../../src/decisions/openMarket/buyOrder.js";

const NOW = new Date("2026-06-15T15:00:00.000Z");

describe("ATR in USD units", () => {
  const hk = (technicals) => ({ symbol: "0579.HK", technicals });

  it("keeps a USD listing's ATR as stored", () => {
    assert.equal(usdAtr(hk({ atr14: 3 }), { limitPrice: 100, priceCurrency: "USD" }), 3);
  });

  it("converts a foreign ATR with the listing's USD rate", () => {
    const atr = usdAtr(hk({ atr14: 0.05 }), {
      limitPrice: 0.24,
      priceCurrency: "HKD",
      fxToUsd: 0.128,
    });
    assert.ok(Math.abs(atr - 0.0064) < 1e-9);
  });

  it("falls back to the ATR's share of the 50-day average", () => {
    const atr = usdAtr(hk({ atr14: 0.05, "50DayMA": 2 }), {
      limitPrice: 0.24,
      priceCurrency: "HKD",
    });
    assert.ok(Math.abs(atr - 0.006) < 1e-9);
  });

  it("falls back to the ATR's share of the listing price when the 50-day average is missing", () => {
    const atr = usdAtr(hk({ atr14: 0.05 }), {
      limitPrice: 0.24,
      nativeLimitPrice: 1.9,
      priceCurrency: "HKD",
    });
    assert.ok(Math.abs(atr - 0.00632) < 1e-5);
  });

  it("returns null when a foreign ATR cannot be converted or is not believable", () => {
    assert.equal(usdAtr(hk({ atr14: 0.05 }), { limitPrice: 0.24, priceCurrency: "HKD" }), null);
    assert.equal(usdAtr(hk({ atr14: 60 }), { limitPrice: 100, priceCurrency: "USD" }), null);
  });

  it("no longer gives a Hong Kong buy the widest stop because of the currency", () => {
    const company = {
      symbol: "0579.HK",
      technicals: { atr14: 0.05, "50DayMA": 1.9 },
      metrics: {},
    };
    const plan = clampTradePlan(
      tradePlanInput({
        company,
        row: { type: "stock" },
        limitPrice: 0.24,
        fairValue: 0.5,
        priceCurrency: "HKD",
        fxToUsd: 0.128,
      })
    );
    // 2.5 x ATR is about 7% of the price, so the 8% floor applies, not the 18% cap.
    assert.equal(plan.stopPrice, 0.22);
  });
});

describe("forward edge", () => {
  const fresh = {
    price: 100,
    stop: 90,
    target: 130,
    atr: 2,
    entryPrice: 100,
    daysHeld: 0,
  };

  it("reads the trend from 1- and 3-month changes", () => {
    assert.equal(trendScore({}), null);
    assert.ok(trendScore({ priceChange1M: 0.15, priceChange3M: 0.3 }) > 0.8);
    assert.ok(trendScore({ priceChange1M: -0.15 }) < -0.8);
  });

  it("scores a rising name above a falling one with the same plan", () => {
    const up = forwardEdge({ ...fresh, priceChange1M: 0.1, priceChange3M: 0.2 });
    const flat = forwardEdge(fresh);
    const down = forwardEdge({ ...fresh, priceChange1M: -0.1, priceChange3M: -0.2 });
    assert.ok(up.edgePct > flat.edgePct && flat.edgePct > down.edgePct);
    // A flat trend still earns the slow pull toward the target.
    assert.ok(flat.edgePct > 0 && flat.edgePct < 1, JSON.stringify(flat));
  });

  it("counts only the first 50% of room toward the value pull", () => {
    const half = forwardEdge({ ...fresh, target: 150 });
    const huge = forwardEdge({ ...fresh, target: 400 });
    assert.equal(huge.valuePullPct, half.valuePullPct);
    assert.equal(huge.roomPct, 300);
  });

  it("caps the gain at the target and flags a name within one ATR of it", () => {
    const atTarget = forwardEdge({ ...fresh, price: 129, priceChange1M: 0.2 });
    assert.ok(atTarget.edgePct <= 0.79);
    assert.equal(atTarget.nearTarget, true);
  });

  it("drags a holding that went nowhere for 20 trading days", () => {
    const base = { ...fresh, price: 101, priceChange1M: 0 };
    const young = forwardEdge({ ...base, daysHeld: 10 });
    const stale = forwardEdge({ ...base, daysHeld: 30 });
    assert.equal(young.stagnant, false);
    assert.equal(stale.stagnant, true);
    assert.ok(stale.edgePct < young.edgePct);
  });

  it("names the gap when a reading is missing", () => {
    assert.equal(forwardEdge({ ...fresh, atr: null }).gap, "no_atr");
    assert.equal(forwardEdge({ ...fresh, stop: 101 }).gap, "no_stop_below_price");
    assert.equal(forwardEdge({ ...fresh, target: null }).gap, "no_target");
  });
});

describe("trailing exit shadow", () => {
  const base = { price: 118, entryPrice: 100, stop: 102, atr: 2, highWater: 120, trend: 0.5 };

  it("would hold a profit sale while the trend is up", () => {
    const out = trailShadow({
      ...base,
      action: "SELL",
      reasons: ["upside_below_maintenance_floor"],
    });
    assert.equal(out.verdict, "would_hold");
    assert.equal(out.armed, true);
    // 5 daily ranges under the 120 peak (owner decision 2027-01-02).
    assert.equal(out.trailStop, 110);
  });

  it("never second-guesses a thesis break or a stop", () => {
    for (const reasons of [
      ["entry_bar_lost"],
      ["stop_loss_breached"],
      ["take_profit_reached", "cash_quality_broken"],
    ]) {
      assert.equal(trailShadow({ ...base, action: "SELL", reasons }).verdict, "agree");
    }
    assert.equal(
      trailShadow({ ...base, trend: -0.2, action: "SELL", reasons: ["entry_edge_halved"] }).verdict,
      "agree"
    );
  });

  it("would sell a hold that fell through the armed trail", () => {
    assert.equal(trailShadow({ ...base, price: 109.5, action: "HOLD" }).verdict, "would_sell");
    assert.equal(trailShadow({ ...base, action: "HOLD" }).verdict, "trailing");
    assert.equal(
      trailShadow({ ...base, price: 105, highWater: 108, action: "HOLD" }).verdict,
      "not_armed"
    );
  });
});

describe("rotation pick", () => {
  const holding = (symbol, edgePct, extra = {}) => ({
    symbol,
    action: "HOLD",
    edgePct,
    checkedAt: NOW.toISOString(),
    sellableNow: true,
    heldTradingDays: 15,
    nearTarget: false,
    bankRank: null,
    ...extra,
  });
  const candidate = { symbol: "NEW.US", edgePct: 3, bankRank: 2 };

  it("rotates the weakest holding when the gap clears costs plus the margin", () => {
    const out = pickRotation({
      candidate,
      holdings: [holding("A.US", 1), holding("B.US", -0.5)],
      now: NOW,
    });
    assert.equal(out.action, "ROTATE");
    assert.equal(out.out, "B.US");
    assert.equal(out.gapPts, 3.5);
    assert.equal(out.hurdlePts, 2.8);
  });

  it("keeps when the gap is under the hurdle", () => {
    const out = pickRotation({ candidate, holdings: [holding("A.US", 1)], now: NOW });
    assert.equal(out.action, "KEEP");
    assert.equal(out.reason, "gap_below_hurdle");
  });

  it("skips holdings that are young, closed, near target, stale or ranked above", () => {
    const out = pickRotation({
      candidate,
      holdings: [
        holding("YOUNG.US", -3, { heldTradingDays: 2 }),
        holding("SHUT.HK", -3, { sellableNow: false }),
        holding("NEAR.US", -3, { nearTarget: true }),
        holding("OLD.US", -3, { checkedAt: "2026-06-14T00:00:00.000Z" }),
        holding("TOP.US", -3, { bankRank: 1 }),
        holding("GONE.US", -3, { action: "SELL" }),
      ],
      now: NOW,
    });
    assert.equal(out.action, "KEEP");
    assert.equal(out.reason, "no_eligible_holding");
    assert.deepEqual(out.blocked, {
      held_too_short: 1,
      exchange_closed: 1,
      near_target: 1,
      stale_check: 1,
      ranks_above_candidate: 1,
      not_a_hold: 1,
    });
  });

  it("stops at the weekly limit and when the candidate has no score", () => {
    const recentRotations = [
      { at: "2026-06-12T00:00:00.000Z" },
      { at: "2026-06-13T00:00:00.000Z" },
    ];
    assert.equal(
      pickRotation({ candidate, holdings: [holding("B.US", -5)], recentRotations, now: NOW })
        .reason,
      "weekly_limit"
    );
    assert.equal(
      pickRotation({ candidate: { symbol: "X", edgePct: null }, holdings: [], now: NOW }).reason,
      "candidate_unscored"
    );
  });
});

describe("shadow outcomes", () => {
  it("counts trading days over a weekend", () => {
    // Friday + 1 trading day = Monday.
    assert.equal(
      addTradingDays("2026-06-12T15:00:00.000Z", 1).toISOString().slice(0, 10),
      "2026-06-15"
    );
    assert.equal(
      addTradingDays("2026-06-12T15:00:00.000Z", 10).toISOString().slice(0, 10),
      "2026-06-26"
    );
  });

  it("lists only the horizons that are due and unscored", () => {
    const entry = { at: "2026-06-01T15:00:00.000Z", outcomes: {} };
    assert.deepEqual(dueHorizons(entry, NOW), [10]);
    assert.deepEqual(dueHorizons({ ...entry, outcomes: { 10: 1.2 } }, NOW), []);
  });

  it("scores each kind so that above zero means the shadow rule won", () => {
    const prices = { OUT: 95, IN: 110, SOLD: 120 };
    assert.equal(
      scoreOutcome(
        { kind: "rotate", symbol: "OUT", price: 100, other: { symbol: "IN", price: 100 } },
        prices
      ),
      14.2
    );
    assert.equal(scoreOutcome({ kind: "sell", symbol: "SOLD", price: 100 }, prices), 20);
    // The trail would have sold at 97 at worst, so a drop to 80 counts as -3%.
    assert.equal(
      scoreOutcome({ kind: "trail_hold", symbol: "X", price: 100, protectiveStop: 97 }, { X: 80 }),
      -3
    );
    assert.equal(scoreOutcome({ kind: "trail_sell", symbol: "X", price: 100 }, { X: 90 }), 9.6);
    assert.equal(scoreOutcome({ kind: "sell", symbol: "MISSING", price: 100 }, prices), null);
  });

  it("summarizes by kind and by real exit reason", () => {
    const summary = summarizeShadow([
      { kind: "sell", reason: "entry_bar_lost", outcomes: { 10: 4, 20: 6 } },
      { kind: "sell", reason: "entry_bar_lost", outcomes: { 10: -2 } },
      { kind: "rotate", outcomes: {} },
    ]);
    assert.deepEqual(summary["sell:entry_bar_lost"]["10d"], {
      n: 2,
      scored: 2,
      meanPct: 1,
      winRate: 0.5,
    });
    assert.deepEqual(summary.rotate["20d"], { n: 1, scored: 0 });
  });
});

describe("readings for the shadow", () => {
  it("a hold carries the USD readings the forward edge needs", () => {
    const out = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 3, openedAt: "2026-05-01T00:00:00.000Z" },
      company: {
        symbol: "AAA.US",
        technicals: { atr14: 2 },
        metrics: {
          PriceChange1M: 0.04,
          PriceChange3M: 0.09,
          valuationDCF: { quality: "HIGH", fairValue: 160, currentPrice: 100, upsidePct: 0.6 },
          cashQuality: { quality: "HIGH", cashRoe: 0.2 },
        },
      },
      thesis: {
        payload: { plannedStopLoss: 90, plannedTakeProfit: 128, entryPrice: 95, upsidePct: 0.7 },
      },
      now: NOW,
    });
    assert.equal(out.action, "HOLD");
    assert.deepEqual(out.readings, {
      price: 100,
      entryPrice: 95,
      stop: 90,
      target: 128,
      atr: 2,
      upside: 0.6,
      priceChange1M: 0.04,
      priceChange3M: 0.09,
      daysHeld: 45.6,
    });
    assert.ok(forwardEdge(out.readings).edgePct != null);
  });

  it("a buy refused for capacity carries the candidate's readings", async () => {
    const row = {
      symbol: "AAA.US",
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: 1.2,
      cashQuality: { quality: "HIGH", cashRoe: 0.2, cfoToNetIncome: 1.2, fcfConversion: 0.9 },
      signs: {
        ValuationDCF_Upside: 1.2,
        CashROECurrent: 0.2,
        CfoToNetIncomeCurrent: 1.2,
        FCFConversionCurrent: 0.9,
      },
      decisionInputs: { isin: "US0000000001" },
    };
    const provider = {
      getCompanyDeepDive: async () => ({
        companies: [
          {
            symbol: "AAA.US",
            technicals: { "52WeekLow": 60, "52WeekHigh": 140, "50DayMA": 98, atr14: 3 },
            metrics: {
              ...row.signs,
              PriceChange1M: 0.06,
              valuationDCF: { quality: "HIGH", fairValue: 220, currentPrice: 100, upsidePct: 1.2 },
            },
          },
        ],
      }),
    };
    const broker = {
      kind: "paper-local",
      getAccountSummary: async () => ({ netLiquidationUsd: 100_000, cash: 100_000 }),
      getPositions: async () => [{ symbol: "OLD.US", quantity: 10, marketPrice: 50 }],
      listOpenOrders: async () => [],
      placeOrder: async () => {
        throw new Error("must not place");
      },
    };
    const out = await executeOpenMarketBuy({
      row,
      now: NOW,
      allowOrderPlacement: true,
      broker,
      provider,
      riskLimits: { requireEntryDecision: false, maxOpenPositions: 1 },
    });
    assert.equal(out.reason, "max_open_positions_exceeded");
    assert.deepEqual(out.readings, {
      price: 100,
      entryPrice: 100,
      stop: 92,
      target: 176,
      atr: 3,
      upside: 1.2,
      priceChange1M: 0.06,
      priceChange3M: null,
      daysHeld: 0,
    });
  });
});
