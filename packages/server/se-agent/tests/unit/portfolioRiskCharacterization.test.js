import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateOrderRisk,
  evaluatePortfolioHalt,
  resolveRiskLimitsFromEnv,
} from "../../src/execution/riskGate.js";
import {
  computePortfolioBudget,
  evaluateHoldingHealth,
  extractStoredCompanyPrice,
  formatPortfolioBudgetForPrompt,
  formatPreopenPriorityForPrompt,
  holdingDaysHeld,
  loadBrokerPortfolioSnapshot,
  loadCompaniesFromDeepDive,
  priceFactorFromSplit,
  resolvePositionValueUsd,
  sellExitReasonCodes,
  splitPriceFactor,
  stopDistancePct,
} from "../../src/decisions/portfolioManager.js";
import {
  executeOpenMarketBuy,
  executeOpenMarketSell,
  isGateway503,
  openMarketBuyCandidates,
  placeWithGateway503Retry,
} from "../../src/decisions/openMarketBuy.js";

/** Monday 11:00 New York: the US session is open. */
const NOW = new Date("2026-06-15T15:00:00.000Z");
/** Sunday: every stock session is closed. */
const SUNDAY = new Date("2026-06-14T15:00:00.000Z");

describe("resolveRiskLimitsFromEnv characterization", () => {
  it("returns the defaults for an empty env", () => {
    const limits = resolveRiskLimitsFromEnv({});
    assert.deepEqual(limits, {
      maxNotionalUsd: 150_000,
      maxPositionWeightPct: 10,
      maxLimitPriceSlippagePct: 5,
      reservedCashPct: 13.75,
      maxDeployedPct: 86.25,
      firstAddPct: 5,
      maxOpenPositions: 0,
      maxDailyLossUsd: 0,
      maxDailyLossPct: 0,
      maxDrawdownPct: 0,
      requireStopLoss: false,
      requireThesis: false,
      requireSessionOpen: true,
      requireEntryDecision: true,
      filingEventDays: 5,
      filingUnreachableDays: 30,
      maxAdvPct: 5,
      maxSectorWeightPct: 15,
      maxSectorHoldings: 3,
      maxCountryWeightPct: 50,
      strategy: {
        benchDays: 5,
        benchMarginRounds: 2,
        buyZone: 8,
        earningsBlockDays: 5,
        etfSeats: 12,
        maxBuysPerExchange: 2,
        minSharedRounds: 12,
        momentumGate: "shadow",
        preopenFocusNames: 8,
        qualityGate: "shadow",
        repeatBuyRank: 3,
        riskParitySizing: "shadow",
        rotationCostPct: 0.8,
        rotationMarginPct: 2,
        rotationMaxPerWeek: 2,
        rotationMinHoldDays: 5,
        sprintLeadMinutes: 15,
        stagnationMaxGainPct: 2.5,
        stagnationRotation: "shadow",
        stagnationTradingDays: 20,
        stockSeats: 24,
        targetAtrPct: 2,
        trailActivatePct: 12,
        trailAtrMult: 1.5,
        trailingExit: "shadow",
      },
    });
    assert.deepEqual(Object.keys(limits).slice(0, 13), [
      "maxNotionalUsd",
      "maxPositionWeightPct",
      "maxLimitPriceSlippagePct",
      "reservedCashPct",
      "maxDeployedPct",
      "firstAddPct",
      "maxOpenPositions",
      "maxDailyLossUsd",
      "maxDailyLossPct",
      "maxDrawdownPct",
      "requireStopLoss",
      "requireThesis",
      "requireSessionOpen",
    ]);
  });

  it("reads valid values, floors max positions, and rejects out-of-range values", () => {
    const limits = resolveRiskLimitsFromEnv({
      AGENT_RISK_MAX_NOTIONAL_USD: "2500",
      AGENT_RISK_MAX_POSITION_WEIGHT_PCT: "7",
      AGENT_RISK_MAX_SLIPPAGE_PCT: "abc",
      AGENT_RISK_RESERVED_CASH_PCT: "0",
      AGENT_RISK_MAX_DEPLOYED_PCT: "101",
      AGENT_RISK_FIRST_ADD_PCT: "21",
      AGENT_RISK_MAX_OPEN_POSITIONS: "4.9",
      AGENT_RISK_MAX_DAILY_LOSS_USD: "-5",
      AGENT_RISK_MAX_DRAWDOWN_PCT: "12",
      AGENT_RISK_REQUIRE_STOP_LOSS: "true",
      AGENT_RISK_REQUIRE_THESIS: "TRUE",
      AGENT_RISK_REQUIRE_SESSION_OPEN: "false",
      AGENT_RISK_ALLOWED_EXCHANGES: " us, xetra ,,",
      AGENT_RISK_ALLOWED_SYMBOLS: " , ",
      AGENT_RISK_BLOCKED_SYMBOLS: "aaa.us",
    });
    assert.equal(limits.maxNotionalUsd, 2500);
    assert.equal(limits.maxPositionWeightPct, 7);
    assert.equal(limits.maxLimitPriceSlippagePct, 5);
    assert.equal(limits.reservedCashPct, 0);
    assert.equal(limits.maxDeployedPct, 86.25);
    assert.equal(limits.firstAddPct, 5);
    assert.equal(limits.maxOpenPositions, 4);
    assert.equal(limits.maxDailyLossUsd, 0);
    assert.equal(limits.maxDrawdownPct, 12);
    assert.equal(limits.requireStopLoss, true);
    assert.equal(limits.requireThesis, false);
    assert.equal(limits.requireSessionOpen, false);
    assert.deepEqual(limits.allowedExchanges, ["US", "XETRA"]);
    assert.equal("allowedSymbols" in limits, false);
    assert.deepEqual(limits.blockedSymbols, ["AAA.US"]);
  });
});

describe("evaluatePortfolioHalt characterization", () => {
  it("names each halt reason in priority order", () => {
    assert.deepEqual(evaluatePortfolioHalt({ ibkrReady: false, equityUsd: 1 }), {
      active: true,
      reason: "ibkr_expired",
      until: null,
      drawdownPct: null,
      dailyLossUsd: null,
    });
    const both = evaluatePortfolioHalt(
      { equityUsd: 80, peakEquityUsd: 100, dayStartEquityUsd: 90 },
      { maxDrawdownPct: 20, maxDailyLossUsd: 5 }
    );
    assert.equal(both.reason, "drawdown");
    assert.equal(both.drawdownPct, 20);
    assert.equal(both.dailyLossUsd, 10);
    const daily = evaluatePortfolioHalt(
      { equityUsd: 80, peakEquityUsd: 100, dayStartEquityUsd: 90 },
      { maxDrawdownPct: 25, maxDailyLossUsd: 10 }
    );
    assert.equal(daily.reason, "daily_loss");
    const day = (equityUsd) =>
      evaluatePortfolioHalt(
        { equityUsd, peakEquityUsd: 20_000, dayStartEquityUsd: 20_000 },
        { maxDailyLossPct: 3 }
      ).reason;
    assert.equal(day(19_401), "none");
    assert.equal(day(19_400), "daily_loss");
    assert.match(daily.until, /T00:00:00\.000Z$/);
    assert.equal(
      evaluatePortfolioHalt({ positionCount: 3 }, { maxOpenPositions: 3 }).reason,
      "max_positions"
    );
    assert.equal(evaluatePortfolioHalt({ deployedPct: 86.25 }).reason, "reserved_cash");
    assert.equal(
      evaluatePortfolioHalt({ deployedPct: 70 }, { maxDeployedPct: 70 }).reason,
      "max_deployed"
    );
    assert.equal(
      evaluatePortfolioHalt({ deployedPct: 99 }, { reservedCashPct: 0, maxDeployedPct: 0 }).reason,
      "none"
    );
    assert.deepEqual(evaluatePortfolioHalt({}), {
      active: false,
      reason: "none",
      until: null,
      drawdownPct: 0,
      dailyLossUsd: 0,
    });
  });
});

describe("evaluateOrderRisk characterization", () => {
  it("lists every reason in the fixed rule order", () => {
    const risk = evaluateOrderRisk(
      {
        side: "BUY",
        orderType: "MKT",
        quantity: 0,
        limitPrice: 0,
        stopLossPrice: -1,
      },
      {
        requireStopLoss: true,
        requireThesis: true,
        haltActive: true,
        allowedExchanges: ["US"],
      }
    );
    assert.deepEqual(risk.reasons, [
      "symbol_required",
      "limit_orders_only",
      "quantity_invalid",
      "new_buys_halted",
      "stop_loss_required",
      "stop_loss_invalid",
      "thesis_required",
      "exchange_not_allowed",
    ]);
    assert.equal(risk.notionalUsd, null);
    assert.equal(risk.exchangeSession, null);
  });

  it("checks budget, weight, session, slippage, and lists on a BUY", () => {
    const risk = evaluateOrderRisk(
      {
        buydySymbol: "aaa.us",
        side: "buy",
        type: "lmt",
        quantity: 10,
        price: 120,
        referencePrice: 100,
        stopLossPrice: 130,
      },
      {
        maxNotionalUsd: 1000,
        accountEquityUsd: 10_000,
        deployedUsd: 8000,
        workingBuyUsd: 500,
        positionCount: 2,
        workingBuyCount: 1,
        maxOpenPositions: 3,
        requireSessionOpen: true,
        now: SUNDAY,
        allowedSymbols: ["bbb.us"],
        blockedSymbols: ["AAA.US"],
        allowedExchanges: ["us"],
      }
    );
    assert.deepEqual(risk.reasons, [
      "max_notional_exceeded",
      "exchange_session_closed",
      "reserved_cash_exceeded",
      "max_open_positions_exceeded",
      "max_position_weight_exceeded",
      "limit_price_above_slippage_collar",
      "stop_loss_must_be_below_buy_limit",
      "symbol_not_in_allowlist",
      "symbol_blocked",
    ]);
    assert.equal(risk.notionalUsd, 1200);
    assert.equal(risk.exchangeSession.known, true);
  });

  it("checks held quantity, working sells, and the sell collar on a SELL", () => {
    const base = {
      buydySymbol: "AAA.US",
      side: "SELL",
      orderType: "LMT",
      limitPrice: 90,
    };
    const notHeld = evaluateOrderRisk(
      { ...base, quantity: 1, referencePrice: 100, stopLossPrice: 80 },
      { positions: [], openOrders: [{ side: "sell", symbol: "aaa.us" }] }
    );
    assert.deepEqual(notHeld.reasons, [
      "position_not_held",
      "working_sell_exists",
      "limit_price_below_slippage_collar",
      "stop_loss_must_be_above_sell_limit",
    ]);
    const tooMany = evaluateOrderRisk(
      { ...base, quantity: 5 },
      { positions: [{ symbol: "AAA.US", quantity: 2 }] }
    );
    assert.deepEqual(tooMany.reasons, ["sell_exceeds_position"]);
    const ok = evaluateOrderRisk(
      { ...base, quantity: 2, now: NOW },
      {
        positions: [{ symbol: "AAA.US", quantity: 2 }],
        requireSessionOpen: true,
        now: NOW,
      }
    );
    assert.deepEqual(ok.reasons, []);
    assert.equal(ok.allowed, true);
  });
});

describe("computePortfolioBudget characterization", () => {
  it("uses its own defaults when no risk limits are passed", () => {
    const budget = computePortfolioBudget({ account: { cash: 100_000 } });
    assert.equal(budget.reservedCashPct, 25);
    assert.equal(budget.maxDeployedPct, 75);
    assert.equal(budget.tranchePct, 5);
    assert.equal(budget.nextTradeCapUsd, 5000);
    assert.equal(budget.hardTradeCeilingUsd, 10_000);
    assert.equal(budget.canOpenNewPosition, true);
  });

  it("returns the unavailable shape when equity is null", () => {
    const budget = computePortfolioBudget({ fallbackEquityUsd: null });
    assert.equal(budget.blockReason, "account_unavailable");
    assert.equal(budget.reservedCashPct, 13.75);
    assert.equal(budget.maxDeployedPct, 86.25);
    assert.equal(budget.positionSlotsRemaining, 0);
  });

  it("counts held, working, and unpriced foreign buys and names the block reason", () => {
    const budget = computePortfolioBudget({
      account: { netLiquidationUsd: 100_000, cash: 40_000 },
      positions: [
        { symbol: "AAA.US", quantity: 10, marketValue: 30_000 },
        { symbol: "BBB.US", quantity: 0, marketValue: 999 },
      ],
      openOrders: [
        { side: "BUY", symbol: "CCC.US", quantity: 10, limitPrice: 100 },
        {
          side: "BUY",
          symbol: "DDD.LSE",
          quantity: 10,
          limitPrice: 100,
          currency: "GBP",
        },
        { side: "SELL", symbol: "AAA.US", quantity: 1, limitPrice: 100 },
      ],
      riskLimits: {
        reservedCashPct: 10,
        maxDeployedPct: 90,
        maxOpenPositions: 3,
      },
    });
    assert.equal(budget.deployedUsd, 30_000);
    assert.equal(budget.workingBuyUsd, 6000);
    assert.deepEqual(budget.heldSymbols, ["AAA.US"]);
    assert.deepEqual(budget.workingSellSymbols, ["AAA.US"]);
    assert.equal(budget.workingBuyCount, 2);
    assert.equal(budget.positionSlotsRemaining, 0);
    assert.equal(budget.blockReason, "max_open_positions_exceeded");
    assert.equal(budget.remainingDeployableUsd, 34_000);

    assert.equal(
      computePortfolioBudget({
        account: { cash: 100 },
        riskLimits: { haltActive: true },
      }).blockReason,
      "new_buys_halted"
    );
    assert.equal(
      computePortfolioBudget({
        account: { netLiquidationUsd: 100, cash: 10 },
        positions: [{ symbol: "AAA.US", quantity: 1, marketValue: 80 }],
        riskLimits: { reservedCashPct: 25 },
      }).blockReason,
      "reserved_cash_exceeded"
    );
    assert.equal(
      computePortfolioBudget({
        account: { netLiquidationUsd: 100, cash: 30 },
        positions: [{ symbol: "AAA.US", quantity: 1, marketValue: 60 }],
        riskLimits: { reservedCashPct: 0, maxDeployedPct: 50 },
      }).blockReason,
      "max_deployed_exceeded"
    );
    assert.equal(
      computePortfolioBudget({
        account: { netLiquidationUsd: 100, cash: 0 },
        riskLimits: { reservedCashPct: 0, maxDeployedPct: 100 },
      }).blockReason,
      "insufficient_cash"
    );
  });
});

describe("portfolio readers characterization", () => {
  it("loads the snapshot, swallowing or throwing account errors", async () => {
    const failing = {
      getAccountSummary: async () => {
        throw new Error("down");
      },
      getPositions: async () => [{ symbol: "A" }],
      listOpenOrders: async () => {
        throw new Error("orders down");
      },
    };
    assert.deepEqual(await loadBrokerPortfolioSnapshot(failing), {
      account: {},
      positions: [],
      openOrders: [],
      strictAccount: true,
    });
    await assert.rejects(
      loadBrokerPortfolioSnapshot(failing, { throwOnAccountError: true }),
      /down/
    );
    assert.deepEqual(
      await loadBrokerPortfolioSnapshot(
        { listOpenOrders: async () => [{ id: 1 }] },
        { fallbackStartingCashUsd: 500 }
      ),
      {
        account: { startingCashUsd: 500 },
        positions: [],
        openOrders: [{ id: 1 }],
        strictAccount: false,
      }
    );
    assert.deepEqual(await loadBrokerPortfolioSnapshot({ getPositions: async () => null }), {
      account: {},
      positions: [],
      openOrders: [],
      strictAccount: false,
    });
  });

  it("dedupes and caps deep-dive symbols", async () => {
    const calls = [];
    const provider = {
      getCompanyDeepDive: async (args) => {
        calls.push(args);
        return [{ symbol: "A" }];
      },
    };
    assert.deepEqual(await loadCompaniesFromDeepDive(provider, ["a", "A", " ", "b"]), [
      { symbol: "A" },
    ]);
    assert.deepEqual(calls[0].symbols, ["A", "B"]);
    assert.deepEqual(await loadCompaniesFromDeepDive(provider, []), []);
    assert.deepEqual(await loadCompaniesFromDeepDive(null, ["A"]), []);
  });

  it("values positions in USD without guessing a foreign price", () => {
    assert.equal(resolvePositionValueUsd({ marketValueUsd: 50, marketValue: 80 }), 50);
    assert.equal(resolvePositionValueUsd({ marketValue: 80 }), 80);
    assert.equal(resolvePositionValueUsd({ quantity: 3, avgCost: 10 }), 30);
    assert.equal(resolvePositionValueUsd({ currency: "GBP", quantity: 3, avgCost: 10 }), 0);
    assert.equal(
      resolvePositionValueUsd({
        currency: "GBP",
        nativeMarketValue: 100,
        fxToUsd: 1.25,
      }),
      125
    );
  });

  it("reads split factors and holding times", () => {
    assert.equal(priceFactorFromSplit("2/1"), 0.5);
    assert.equal(priceFactorFromSplit("1:4"), 4);
    assert.equal(priceFactorFromSplit("3.000000"), 1 / 3);
    assert.equal(priceFactorFromSplit("0/1"), null);
    assert.equal(priceFactorFromSplit(""), null);
    assert.equal(
      splitPriceFactor({ LastSplitDate: "2026-02-01", LastSplitFactor: "3:2" }, "2026-01-01"),
      null
    );
    assert.equal(
      splitPriceFactor({ lastSplitDate: "2026-02-01", lastSplitFactor: "1:5" }, "2026-01-01"),
      5
    );
    assert.equal(
      splitPriceFactor({ LastSplitDate: "2026-01-01", LastSplitFactor: "2:1" }, "2026-01-01"),
      null
    );
    assert.equal(holdingDaysHeld({ openedAt: "2026-06-13T15:00:00.000Z" }, {}, NOW), 2);
    assert.equal(holdingDaysHeld({}, { entryAt: "nope" }, NOW), null);
    assert.equal(stopDistancePct(100, 92.5), 7.5);
    assert.equal(stopDistancePct(0, 1), null);
    assert.deepEqual(sellExitReasonCodes(["thesis_intact", "stop_loss_breached"]), [
      "stop_loss_breached",
    ]);
  });
});

describe("extractStoredCompanyPrice characterization", () => {
  it("returns USD prices for a USD listing", () => {
    assert.deepEqual(
      extractStoredCompanyPrice({
        technicals: { "52WeekLow": 50, "52WeekHigh": 150, "50DayMA": 95 },
        metrics: {
          valuationDCF: {
            fairValue: 200.123,
            upsidePct: 1,
            currentPrice: 101.456,
          },
        },
      }),
      {
        limitPrice: 101.46,
        fairValue: 200.12,
        nativeLimitPrice: 101.46,
        nativeFairValue: 200.12,
        priceCurrency: "USD",
        fxToUsd: 1,
      }
    );
  });

  it("falls back from a price outside the band to the upside and the average", () => {
    const out = extractStoredCompanyPrice({
      technicals: { "52WeekLow": 50, "52WeekHigh": 150, "50DayMA": 95 },
      metrics: {
        valuationDCF: { fairValue: 400, upsidePct: 1, currentPrice: 300 },
      },
    });
    assert.equal(out.limitPrice, 95);
  });

  // Prod 2026-12-16, ERO.TO: the price was 4% under a stored 52-week low and the 50-day average
  // (51% higher) was used instead.
  const cad = (price, technicals = {}) =>
    extractStoredCompanyPrice({
      listing: { currency: "CAD" },
      exchangeInfo: { currency: "CAD", fxToUsd: 0.7 },
      technicals: { "52WeekLow": 28.9, "52WeekHigh": 56.62, "50DayMA": 41.9148, ...technicals },
      metrics: {
        valuationDCF: {
          fairValue: 29.45077972145167,
          upsidePct: price == null ? 0.06358901124780325 : null,
          inputs: { currentPrice: price },
          metadata: { currency: "CAD", priceCurrency: "CAD", statementCurrency: "CAD" },
        },
      },
    });

  it("uses a price a little under the stored 52-week low, not the average", () => {
    const out = cad(null);
    assert.equal(out.nativeLimitPrice, 27.69);
    assert.equal(out.limitPrice, 19.38);
  });

  it("uses a price a little over the stored 52-week high", () => {
    assert.equal(cad(58.9).nativeLimitPrice, 58.9);
  });

  // Prod 2026-12-16, 007070.KO: fair value cut at 50,000 KRW, upside from before the cut.
  it("gives no slack to a price backed out of a capped fair value", () => {
    const out = (high) =>
      extractStoredCompanyPrice({
        listing: { currency: "KRW" },
        exchangeInfo: { currency: "KRW", fxToUsd: 0.00074728 },
        technicals: { "52WeekLow": 17800, "52WeekHigh": 29950, "50DayMA": 21854 },
        metrics: {
          valuationDCF: {
            fairValue: 50000,
            upsidePct: 2.4201677621210758,
            range: { low: 50000, high },
            metadata: { currency: "KRW", priceCurrency: "KRW", statementCurrency: "KRW" },
          },
        },
      }).nativeLimitPrice;
    assert.equal(out(50000), 21854);
    assert.equal(out(65000), 14619.1659);
  });

  it("still rejects a unit error: 100x minor units and a 7x currency rate", () => {
    assert.equal(cad(4000).nativeLimitPrice, 41.9148);
    assert.equal(cad(0.4).nativeLimitPrice, 41.9148);
    assert.equal(cad(40 * 7.8).nativeLimitPrice, 41.9148);
    assert.equal(cad(40 / 7.8).nativeLimitPrice, 41.9148);
  });

  it("refuses a foreign listing with no FX rate", () => {
    assert.deepEqual(
      extractStoredCompanyPrice({
        listing: { currency: "EUR" },
        metrics: { valuationDCF: { fairValue: 10, currentPrice: 8 } },
      }),
      {
        limitPrice: null,
        fairValue: 10,
        nativeLimitPrice: null,
        nativeFairValue: null,
        priceCurrency: "EUR",
        fxToUsd: null,
      }
    );
  });

  it("converts a foreign listing with an FX rate", () => {
    assert.deepEqual(
      extractStoredCompanyPrice({
        listing: { currency: "EUR" },
        technicals: { "52WeekLow": 50, "52WeekHigh": 150, "50DayMA": 100 },
        metrics: {
          valuationDCF: {
            fairValue: 220,
            upsidePct: 1,
            inputs: { currentPrice: 100 },
            metadata: { currency: "USD", fxRate: 1.1 },
          },
        },
      }),
      {
        limitPrice: 110,
        fairValue: 220,
        nativeLimitPrice: 100,
        nativeFairValue: 200,
        priceCurrency: "EUR",
        fxToUsd: 1.1,
      }
    );
  });

  it("reads a USD-statement foreign listing through the upside", () => {
    assert.deepEqual(
      extractStoredCompanyPrice({
        listing: { currency: "HKD" },
        technicals: { "52WeekLow": 5, "52WeekHigh": 15, "50DayMA": 10 },
        metrics: {
          valuationDCF: {
            fairValue: 2.56,
            upsidePct: 1,
            metadata: { currency: "USD", statementCurrency: "USD", fxRate: 1 },
          },
        },
      }),
      {
        limitPrice: 1.28,
        fairValue: 2.56,
        nativeLimitPrice: 10,
        nativeFairValue: 20,
        priceCurrency: "HKD",
        fxToUsd: 0.128,
      }
    );
  });
});

describe("evaluateHoldingHealth characterization", () => {
  const company = (dcf, extra = {}) => ({
    metrics: {
      valuationDCF: { currentPrice: 100, fairValue: 200, ...dcf },
      ...extra,
    },
  });

  it("returns NONE for a missing position and HOLD for a working sell", () => {
    assert.deepEqual(evaluateHoldingHealth({}), {
      symbol: "",
      quantity: 0,
      action: "NONE",
      reasons: [],
      reasonText: "",
      limitPrice: null,
    });
    const working = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 2 },
      openOrders: [{ side: "sell", symbol: "AAA.US" }],
    });
    assert.equal(working.action, "HOLD");
    assert.deepEqual(working.reasons, ["working_sell_exists"]);
  });

  it("lists every sell reason with its detail text", () => {
    const out = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 2 },
      company: company(
        { quality: "LOW", upsidePct: -0.1 },
        {
          cashQuality: {
            quality: "LOW",
            cashRoe: -0.2,
            cfoToNetIncome: 1,
            fcfConversion: 0,
          },
        }
      ),
      thesis: {
        payload: {
          plannedStopLoss: 105,
          plannedTakeProfit: 90,
          upsidePct: 0.8,
        },
      },
      now: NOW,
    });
    assert.equal(out.action, "SELL");
    assert.deepEqual(out.reasons, [
      "stop_loss_breached",
      "take_profit_reached",
      "thesis_dcf_broken",
      "cash_quality_broken",
      "entry_bar_lost",
      "upside_below_maintenance_floor",
      "entry_edge_halved",
    ]);
    assert.equal(
      out.reasonText,
      "SELL AAA.US (2 sh): price 100 <= stop 105; price 100 >= target 90; DCF upside -10% < 0 (price 100 vs FV 200); cash quality turned negative (quality LOW, cashRoe -0.2, fcfConversion 0); entry edge gone (DCF quality LOW is no longer HIGH); DCF upside -10% is below the 35% hold floor; DCF upside -10% is under half the entry upside +80%."
    );
    assert.equal(out.nativeLimitPrice, 100);
    assert.equal(out.priceCurrency, "USD");
  });

  it("flags N/A quality as a broken thesis with and without a stored thesis", () => {
    const na = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 1 },
      company: company({
        quality: "N/A",
        upsidePct: 0.5,
        reasonCode: "neg_fcf",
      }),
    });
    assert.deepEqual(na.reasons, ["thesis_dcf_broken"]);
    assert.match(na.reasonText, /DCF quality N\/A \(neg_fcf\)/);
    const naWithThesis = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 1 },
      company: company({ quality: "N/A", upsidePct: 0.5 }),
      thesis: { payload: { dcfQuality: "MEDIUM" } },
    });
    assert.deepEqual(naWithThesis.reasons, ["thesis_dcf_broken"]);
  });

  it("reads bare cash metrics when no cash quality block is stored", () => {
    const out = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 1 },
      company: company({ quality: "HIGH", upsidePct: 0.5 }, { CashROECurrent: -0.01 }),
    });
    assert.deepEqual(out.reasons, ["cash_quality_broken"]);
  });

  it("summarizes a healthy hold", () => {
    const out = evaluateHoldingHealth({
      position: {
        symbol: "AAA.US",
        quantity: 3,
        openedAt: "2026-05-01T00:00:00.000Z",
      },
      company: company(
        { quality: "HIGH", upsidePct: 0.6 },
        { cashQuality: { quality: "HIGH", cashRoe: 0.2 } }
      ),
      thesis: { payload: { plannedStopLoss: 90, upsidePct: 0.7 } },
      now: NOW,
    });
    assert.deepEqual(out, {
      symbol: "AAA.US",
      quantity: 3,
      action: "HOLD",
      reasons: ["thesis_intact", "rethesis_due"],
      reasonText:
        "HOLD AAA.US (3 sh): thesis intact · DCF HIGH +60% · CashROE +20% · px 100 · upside +60% · stop +10% · held 45d · rethesis due.",
      limitPrice: 100,
      nativeLimitPrice: 100,
      priceCurrency: "USD",
      isin: null,
      referencePrice: 100,
      plannedStopLoss: 90,
      stopMoved: false,
      checkedPrice: 100,
      priceSource: "stored",
      upsidePct: 0.6,
      stopDistancePct: 10,
      daysHeld: 45,
      brokerProtected: false,
      cancelOrderIds: [],
      brokerStopOrder: null,
      readings: {
        price: 100,
        entryPrice: null,
        stop: 90,
        target: null,
        atr: null,
        upside: 0.6,
        priceChange1M: null,
        priceChange3M: null,
        daysHeld: 45.6,
      },
    });
  });
});

describe("prompt formatters characterization", () => {
  it("formats the budget line and the pre-open preset", () => {
    const budget = computePortfolioBudget({
      account: { cash: 100_000 },
      riskLimits: { maxOpenPositions: 5 },
    });
    const text = formatPortfolioBudgetForPrompt(budget, [
      { symbol: "AAA.US", qty: 2, avgCost: 10.5, uPnl: -3 },
      { symbol: "BBB.US", qty: 0 },
    ]);
    assert.match(
      text,
      /^PORTFOLIO & BUDGET: Equity \$100000 · Cash \$100000 · Deployed \$0 \(0%\)/
    );
    assert.match(text, /Slots 0\/5 open \(5 left\)\. Next BUY fills/);
    assert.match(text, /HELD POSITIONS: AAA\.US 2@10\.5 \(uPnL -3\)\.$/);
    const paused = formatPortfolioBudgetForPrompt({
      ...budget,
      canOpenNewPosition: false,
      blockReason: "x",
    });
    assert.match(
      paused,
      /New BUYs paused \(x\); review\/sell held positions still active\. HELD POSITIONS: none\.$/
    );
    assert.equal(formatPortfolioBudgetForPrompt(null), "");
    assert.equal(formatPreopenPriorityForPrompt([{ exchange: "", symbols: ["A"] }]), "");
    assert.equal(
      formatPreopenPriorityForPrompt([{ exchange: "TSE", symbols: ["A", null, "B"] }]),
      "PRE-OPEN PRESET (strict, top performers only): TSE: A, B. Use this list when that market opens. Do not rescreen the whole market. The wide walk continues after this pass."
    );
  });
});

describe("gateway 503 retry characterization", () => {
  it("detects 503 errors", () => {
    assert.equal(isGateway503({ statusCode: 503 }), true);
    assert.equal(isGateway503({ status: "503" }), true);
    assert.equal(isGateway503(new Error("HTTP 503 from gateway")), true);
    assert.equal(isGateway503(new Error("Service Unavailable")), true);
    assert.equal(isGateway503(new Error("5030 widgets")), false);
    assert.equal(isGateway503(null), false);
  });

  it("throws other errors at once and retries a 503 once before success", async () => {
    let calls = 0;
    await assert.rejects(
      placeWithGateway503Retry(async () => {
        calls += 1;
        throw new Error("boom");
      }, {}),
      /boom/
    );
    assert.equal(calls, 1);
    calls = 0;
    const out = await placeWithGateway503Retry(
      async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("unavailable"), { statusCode: 503 });
        return "ok";
      },
      { symbol: "AAA.US", side: "BUY" }
    );
    assert.equal(out, "ok");
    assert.equal(calls, 2);
  });

  it("never sends an order again after a 503 on the send itself", async () => {
    let calls = 0;
    const sent = Object.assign(new Error("IBKR Gateway 503 /orders: Service Unavailable"), {
      statusCode: 503,
      orderSent: true,
    });
    await assert.rejects(
      placeWithGateway503Retry(
        async () => {
          calls += 1;
          throw sent;
        },
        { symbol: "CVS.US", side: "BUY" }
      ),
      (error) => error === sent
    );
    assert.equal(calls, 1);
  });
});

const BUY_ROW = {
  symbol: "AAA.US",
  type: "stock",
  dcfQuality: "HIGH",
  upsidePct: 1.2,
  cashQuality: {
    quality: "HIGH",
    cashRoe: 0.2,
    cfoToNetIncome: 1.2,
    fcfConversion: 0.9,
  },
  signs: {
    ValuationDCF_Upside: 1.2,
    CashROECurrent: 0.2,
    CfoToNetIncomeCurrent: 1.2,
    FCFConversionCurrent: 0.9,
  },
  decisionInputs: { isin: "US0000000001" },
};

function buyProvider(overrides = {}) {
  return {
    getCompanyDeepDive: async () => ({
      companies: [
        {
          symbol: "AAA.US",
          technicals: {
            "52WeekLow": 60,
            "52WeekHigh": 140,
            "50DayMA": 98,
            atr14: 3,
          },
          metrics: {
            ...BUY_ROW.signs,
            valuationDCF: {
              quality: "HIGH",
              fairValue: 220,
              currentPrice: 100,
              upsidePct: 1.2,
            },
            ...overrides,
          },
        },
      ],
    }),
  };
}

function buyBroker(extra = {}) {
  const placed = [];
  return {
    placed,
    broker: {
      kind: "paper-local",
      getAccountSummary: async () => ({
        netLiquidationUsd: 100_000,
        cash: 100_000,
      }),
      getPositions: async () => [],
      listOpenOrders: async () => [],
      // The paper adapter's own rule (whole shares); real brokers read contract rules.
      getContractLot: async () => ({ lotSize: 1, minSize: 1, source: "simulated_whole_shares" }),
      placeOrder: async (order) => {
        placed.push(order);
        return { status: "filled", orderId: "b1" };
      },
      ...extra,
    },
  };
}

const BUY_LIMITS = {
  requireEntryDecision: false,
  reservedCashPct: 13.75,
  maxDeployedPct: 86.25,
};

describe("executeOpenMarketBuy characterization", () => {
  it("refuses before any read", async () => {
    assert.deepEqual(await executeOpenMarketBuy({ row: {} }), {
      symbol: "",
      placed: false,
      reason: "symbol_required",
    });
    const gap = await executeOpenMarketBuy({
      row: { symbol: "aaa.us" },
      now: NOW,
    });
    assert.equal(gap.reason, "preopen_data_gap");
    assert.deepEqual(gap.reasons, ["decision_inputs_missing"]);
    assert.equal(
      (await executeOpenMarketBuy({ row: BUY_ROW, now: SUNDAY })).reason,
      "exchange_session_closed"
    );
    assert.equal(
      (await executeOpenMarketBuy({ row: BUY_ROW, now: NOW })).reason,
      "placement_disabled"
    );
    assert.equal(
      (
        await executeOpenMarketBuy({
          row: BUY_ROW,
          now: NOW,
          allowOrderPlacement: true,
        })
      ).reason,
      "broker_unavailable"
    );
  });

  it("places a sized bracket order and saves the thesis", async () => {
    let lotExtras = null;
    const base = buyBroker();
    const broker = {
      ...base.broker,
      getContractLot: async (sym, extras) => {
        lotExtras = extras;
        return base.broker.getContractLot(sym, extras);
      },
    };
    const { placed } = base;
    const saved = [];
    const out = await executeOpenMarketBuy({
      row: BUY_ROW,
      now: NOW,
      allowOrderPlacement: true,
      broker,
      provider: buyProvider(),
      riskLimits: BUY_LIMITS,
      saveThesis: async (thesis) => saved.push(thesis),
    });
    assert.equal(out.placed, true, JSON.stringify(out));
    assert.equal(lotExtras?.isin, "US0000000001");
    assert.equal(out.reason, "placed");
    assert.equal(placed.length, 1);
    const order = placed[0];
    assert.equal(order.side, "BUY");
    assert.equal(order.quantity, 50);
    assert.equal(order.limitPrice, 100);
    assert.equal(order.stopLossPrice, 92);
    assert.equal(order.takeProfitPrice, 176);
    assert.equal(order.nativeLimitPrice, 100);
    assert.equal(order.nativeStopLossPrice, 92);
    assert.equal(order.nativeTakeProfitPrice, 220);
    assert.equal(order.isin, "US0000000001");
    assert.equal(order.priceCurrency, "USD");
    assert.equal(order.priceValidatedByBuydy, true);
    assert.match(
      order.thesis,
      /^BUY AAA\.US: .* · R:R \d+(\.\d+)? · Next cap \$5000 \(cash floor is not a target\)$/
    );
    assert.equal(saved.length, 1);
    assert.equal(saved[0].entryFairValue, 220);
    assert.equal(saved[0].entrySnapshot.readings.CashROECurrent, 0.2);
    assert.equal(saved[0].entrySnapshot.at, NOW.toISOString());
    const { entryFairValue, entrySnapshot, ...savedThesis } = saved[0];
    void entryFairValue;
    void entrySnapshot;
    assert.deepEqual(
      { ...savedThesis, oneLiner: undefined },
      {
        buydySymbol: "AAA.US",
        side: "BUY",
        dcfQuality: "HIGH",
        upsidePct: 1.2,
        oneLiner: undefined,
        plannedStopLoss: 92,
        plannedTakeProfit: 176,
        entryPrice: 100,
        entryAt: NOW.toISOString(),
        status: "open",
        brokerLimitPrice: null,
        brokerStopLossPrice: null,
        brokerTakeProfitPrice: null,
        priceCurrency: "USD",
        highWaterPrice: 100,
        highWaterAt: NOW.toISOString(),
        trailingActive: false,
        trailingActivatedAt: null,
        trailingStop: null,
      }
    );
  });

  it("maps broker refusal codes and the 503 path", async () => {
    const coded = buyBroker({
      placeOrder: async () => {
        throw Object.assign(new Error("whatif"), {
          code: "IBKR_WHATIF_REJECTED",
        });
      },
    });
    const refused = await executeOpenMarketBuy({
      row: BUY_ROW,
      now: NOW,
      allowOrderPlacement: true,
      broker: coded.broker,
      provider: buyProvider(),
      riskLimits: BUY_LIMITS,
    });
    assert.equal(refused.reason, "ibkr_whatif_rejected");
    assert.deepEqual(refused.reasons, ["ibkr_whatif_rejected"]);
    assert.equal(refused.error, "whatif");
    assert.equal(refused.order.side, "BUY");

    const other = buyBroker({
      placeOrder: async () => {
        throw Object.assign(new Error("odd"), { code: "SOMETHING_ELSE" });
      },
    });
    await assert.rejects(
      executeOpenMarketBuy({
        row: BUY_ROW,
        now: NOW,
        allowOrderPlacement: true,
        broker: other.broker,
        provider: buyProvider(),
        riskLimits: BUY_LIMITS,
      }),
      /odd/
    );
  });

  it("reports broker lot failures and skips below-minimum buys without submitting orders", async () => {
    let orderCalls = 0;
    const run = (lot) =>
      executeOpenMarketBuy({
        row: BUY_ROW,
        now: NOW,
        allowOrderPlacement: true,
        broker: buyBroker({
          getContractLot: async () => lot,
          placeOrder: async () => {
            orderCalls++;
            assert.fail("refused buys must not reach the broker");
          },
        }).broker,
        provider: buyProvider(),
        riskLimits: BUY_LIMITS,
      });
    for (const reason of [
      "ibkr_contract_no_match",
      "ibkr_contract_lookup_error",
      "ibkr_lot_rules_unavailable",
    ]) {
      const refusal = await run({ reason });
      assert.equal(refusal.placed, false);
      assert.equal(refusal.reason, "lot_size_unknown");
      assert.deepEqual(refusal.reasons, [reason]);
      assert.equal(refusal.evaluatedAt, NOW.toISOString());
    }
    const lot = { lotSize: 1_000_000, minSize: 2_000_000 };
    const first = await run(lot);
    const next = await run(lot);
    assert.equal(first.placed, false);
    assert.equal(first.reason, "EXCEEDS_LOT_BUDGET");
    assert.deepEqual(first.reasons, ["skip_below_broker_minimum"]);
    assert.equal(first.lotSize, lot.lotSize);
    assert.equal(first.minSize, lot.minSize);
    assert.ok(first.requestedShares > 0 && first.requestedShares < first.minSize);
    assert.equal(next.requestedShares, first.requestedShares);
    assert.equal(orderCalls, 0);
  });

  // Prod 2026-12-16, TELIA1.HE: seated at +426% upside, recalculated the next day to -48%.
  it("judges a seat on the fresh DCF and names the reading that fails", async () => {
    const run = (valuationDCF) =>
      executeOpenMarketBuy({
        row: BUY_ROW,
        now: NOW,
        allowOrderPlacement: true,
        broker: buyBroker().broker,
        provider: buyProvider({ valuationDCF }),
        riskLimits: BUY_LIMITS,
      });
    const base = { quality: "HIGH", fairValue: 220, currentPrice: 100, upsidePct: 1.2 };
    const stale = await run({ ...base, fairValue: 52, upsidePct: -0.48 });
    assert.equal(stale.reason, "quality_bar");
    assert.deepEqual(stale.reasons, ["dcf_upside_below_bar"]);
    const low = await run({ ...base, quality: "LOW" });
    assert.equal(low.reason, "quality_bar");
    assert.deepEqual(low.reasons, ["dcf_quality_below_bar"]);
    const missing = await run({
      ...base,
      quality: "N/A",
      metadata: { reasonCode: "MISSING_DATA" },
    });
    assert.equal(missing.reason, "quality_bar");
    assert.deepEqual(missing.reasons, []);
  });

  it("refuses on stored data and budget", async () => {
    const run = (extra) =>
      executeOpenMarketBuy({
        row: BUY_ROW,
        now: NOW,
        allowOrderPlacement: true,
        broker: buyBroker().broker,
        provider: buyProvider(),
        riskLimits: BUY_LIMITS,
        ...extra,
      });
    const unread = await run({
      provider: {
        getCompanyDeepDive: async () => {
          throw new Error("api down");
        },
      },
    });
    assert.equal(unread.reason, "price_unread");
    assert.equal(unread.error, "api down");
    // No lot from the broker: refuse (logged with reason), never guess a lot.
    const noLot = await run({ broker: buyBroker({ getContractLot: async () => null }).broker });
    assert.equal(noLot.reason, "lot_size_unknown");
    assert.equal(noLot.placed, false);
    assert.equal(
      (
        await run({
          row: {
            ...BUY_ROW,
            signs: { ...BUY_ROW.signs, ValuationDCF_Upside: 0.1 },
            upsidePct: 0.1,
          },
        })
      ).reason,
      "quality_bar"
    );
    assert.equal(
      (
        await run({
          provider: {
            getCompanyDeepDive: async () => [
              {
                symbol: "AAA.US",
                metrics: { valuationDCF: { quality: "HIGH", upsidePct: 1.2 } },
              },
            ],
          },
        })
      ).reason,
      "no_stored_price"
    );
    assert.equal(
      (
        await run({
          broker: buyBroker({
            getPositions: async () => [{ symbol: "AAA.US", quantity: 1 }],
          }).broker,
        })
      ).reason,
      "already_held"
    );
    assert.equal(
      (
        await run({
          broker: buyBroker({
            listOpenOrders: async () => [
              { side: "BUY", symbol: "AAA.US", quantity: 1, limitPrice: 1 },
            ],
          }).broker,
        })
      ).reason,
      "working_order_exists"
    );
    const blocked = await run({
      riskLimits: { ...BUY_LIMITS, haltActive: true },
    });
    assert.equal(blocked.reason, "new_buys_halted");
    assert.deepEqual(blocked.reasons, ["new_buys_halted"]);
    const noPlan = await run({
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "AAA.US",
              metrics: {
                ...BUY_ROW.signs,
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 220,
                  currentPrice: 100,
                  upsidePct: 1.2,
                },
              },
            },
          ],
        }),
      },
    });
    assert.equal(noPlan.reason, "trade_plan_unavailable");
    assert.deepEqual(noPlan.reasons, ["missing_atr"]);
    assert.deepEqual(noPlan.planInputs, {
      entry: 100,
      atr14: null,
      fair: 220,
      week52: null,
      analyst: null,
      etf: false,
    });
    const gated = await run({
      riskLimits: { ...BUY_LIMITS, blockedSymbols: ["AAA.US"] },
    });
    assert.equal(gated.reason, "risk_gate");
    assert.deepEqual(gated.reasons, ["symbol_blocked"]);
  });
});

describe("executeOpenMarketSell characterization", () => {
  const brokenProvider = {
    getCompanyDeepDive: async () => ({
      companies: [
        {
          symbol: "AAA.US",
          metrics: {
            valuationDCF: {
              quality: "HIGH",
              fairValue: 90,
              currentPrice: 100,
              upsidePct: -0.1,
            },
          },
        },
      ],
    }),
  };

  it("waits, holds, and refuses without placement", async () => {
    assert.deepEqual(await executeOpenMarketSell({ position: {} }), {
      symbol: "",
      action: "NONE",
      placed: false,
      reason: "position_not_held",
    });
    const position = { symbol: "AAA.US", quantity: 2 };
    assert.equal((await executeOpenMarketSell({ position, now: SUNDAY })).action, "WAIT");
    const off = await executeOpenMarketSell({
      position,
      now: NOW,
      provider: brokenProvider,
    });
    assert.equal(off.action, "SELL");
    assert.equal(off.reason, "placement_disabled");
    assert.match(off.thesis, /Session is not ready, so no order was sent\.$/);
    const unread = await executeOpenMarketSell({
      position,
      now: NOW,
      provider: {
        getCompanyDeepDive: async () => {
          throw new Error("x");
        },
      },
    });
    assert.equal(unread.reason, "company_unread");
    const acct = await executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      broker: {
        getAccountSummary: async () => {
          throw new Error("401");
        },
      },
    });
    assert.equal(acct.action, "HOLD");
    assert.equal(acct.reason, "account_unavailable");
    assert.ok(acct.reasons.includes("thesis_dcf_broken"));
    assert.ok(acct.reasons.includes("account_unavailable"));
  });

  it("saves a ratcheted stop on a hold", async () => {
    const saved = [];
    const out = await executeOpenMarketSell({
      position: { symbol: "AAA.US", quantity: 2 },
      now: NOW,
      allowOrderPlacement: true,
      thesis: {
        payload: {
          entryPrice: 80,
          plannedStopLoss: 70,
          upsidePct: 0.6,
          dcfQuality: "HIGH",
        },
      },
      saveThesis: async (t) => saved.push(t),
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "AAA.US",
              metrics: {
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 200,
                  currentPrice: 100,
                  upsidePct: 0.6,
                },
              },
            },
          ],
        }),
      },
      broker: {
        getAccountSummary: async () => ({ cash: 1000 }),
        getPositions: async () => [{ symbol: "AAA.US", quantity: 2 }],
      },
    });
    assert.equal(out.action, "HOLD");
    assert.equal(out.reason, "thesis_intact");
    assert.deepEqual(saved, [
      {
        buydySymbol: "AAA.US",
        side: "BUY",
        status: "open",
        plannedStopLoss: 81.6,
        entryPrice: 80,
        entryAt: undefined,
      },
    ]);
  });

  it("refuses a sell with no broker, no price, or a risk-gate miss, and places otherwise", async () => {
    const position = { symbol: "AAA.US", quantity: 2 };
    const account = {
      getAccountSummary: async () => ({ cash: 1000 }),
      getPositions: async () => [position],
    };
    assert.equal(
      (
        await executeOpenMarketSell({
          position,
          now: NOW,
          allowOrderPlacement: true,
          provider: brokenProvider,
          broker: account,
        })
      ).reason,
      "broker_unavailable"
    );
    const noPrice = await executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [{ symbol: "AAA.US", metrics: { valuationDCF: { quality: "N/A" } } }],
        }),
      },
      broker: { ...account, placeOrder: async () => ({}) },
    });
    assert.equal(noPrice.reason, "no_stored_price");
    const gated = await executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      riskLimits: { blockedSymbols: ["AAA.US"] },
      broker: { ...account, placeOrder: async () => ({}) },
    });
    assert.equal(gated.reason, "risk_gate");
    assert.deepEqual(gated.reasons, ["symbol_blocked"]);
    const orders = [];
    const saved = [];
    const sold = await executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      saveThesis: async (t) => saved.push(t),
      broker: {
        ...account,
        placeOrder: async (o) => {
          orders.push(o);
          return { status: "filled" };
        },
      },
    });
    assert.equal(sold.placed, true);
    assert.equal(sold.reason, "placed");
    assert.equal(orders[0].quantity, 2);
    assert.equal(orders[0].limitPrice, 100);
    assert.equal(orders[0].nativeLimitPrice, 100);
    assert.equal(saved[0].status, "invalidated");
    assert.deepEqual(saved[0].reasonCodes, sold.reasons);
    const failing = await executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      broker: {
        ...account,
        placeOrder: async () => {
          throw Object.assign(new Error("Service Unavailable"), {
            statusCode: 503,
          });
        },
      },
    });
    assert.equal(failing.reason, "gateway_503");
    assert.equal("session" in failing, false);
  });
});

describe("openMarketBuyCandidates characterization", () => {
  it("returns only open, clearing, unheld names", () => {
    const rows = [
      BUY_ROW,
      { ...BUY_ROW, symbol: "BBB.US" },
      {
        ...BUY_ROW,
        symbol: "CCC.US",
        signs: { ...BUY_ROW.signs, ValuationDCF_Upside: 0.2 },
        upsidePct: 0.2,
      },
    ];
    assert.deepEqual(
      openMarketBuyCandidates(rows, NOW, { heldSymbols: ["bbb.us"] }).map((i) => i.symbol),
      ["AAA.US"]
    );
    assert.deepEqual(openMarketBuyCandidates(rows, SUNDAY), []);
  });
});

describe("regression: a missing position row reads as not held", () => {
  it("resolvePositionQuantity and resolvePositionSymbol accept null", async () => {
    const { resolvePositionQuantity, resolvePositionSymbol } = await import(
      "../../src/decisions/portfolioManager.js"
    );
    assert.equal(resolvePositionQuantity(null), 0);
    assert.equal(resolvePositionSymbol(null), "");
    assert.equal(resolvePositionValueUsd(null), 0);
  });

  it("refuses a sell through the risk gate when the live book no longer holds the name", async () => {
    const out = await executeOpenMarketSell({
      position: { symbol: "AAA.US", quantity: 2 },
      now: NOW,
      allowOrderPlacement: true,
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "AAA.US",
              metrics: {
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 90,
                  currentPrice: 100,
                  upsidePct: -0.1,
                },
              },
            },
          ],
        }),
      },
      broker: {
        getAccountSummary: async () => ({ cash: 1000 }),
        getPositions: async () => [],
        placeOrder: async () => {
          throw new Error("must not place");
        },
      },
    });
    assert.equal(out.action, "SELL");
    assert.equal(out.placed, false);
    assert.equal(out.reason, "risk_gate");
    assert.ok(out.reasons.includes("position_not_held"));
  });
});
