import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { thesisPayloadFromInput } from "../../src/journal/agentTraderJournal.js";
import {
  computePortfolioBudget,
  evaluateHoldingHealth,
  extractStoredCompanyPrice,
  splitPriceFactor,
} from "../../src/decisions/portfolioManager.js";

describe("extractStoredCompanyPrice minor units", () => {
  it("scales a GBX fair value to pounds once", () => {
    const priced = extractStoredCompanyPrice({
      metrics: {
        valuationDCF: {
          fairValue: 1250,
          upsidePct: 0.25,
          currentPrice: 1000,
          metadata: {
            currency: "GBX",
            priceCurrency: "GBX",
            statementCurrency: "GBX",
          },
        },
      },
      technicals: { "50DayMA": 1000, "52WeekLow": 800, "52WeekHigh": 1400 },
    });
    assert.equal(priced.fairValue, 12.5);
    assert.equal(priced.priceCurrency, "GBP");
  });

  it("does not scale a GBP row already marked as major units", () => {
    const priced = extractStoredCompanyPrice({
      metrics: {
        valuationDCF: {
          fairValue: 12.5,
          upsidePct: 0.25,
          currentPrice: 10,
          metadata: {
            currency: "USD",
            priceCurrency: "GBP",
            priceUnit: "major",
            statementCurrency: "GBP",
            fxRate: 1.25,
          },
        },
      },
      technicals: { "50DayMA": 10, "52WeekLow": 8, "52WeekHigh": 14 },
    });
    assert.equal(priced.fairValue, 12.5);
    assert.equal(priced.priceCurrency, "GBP");
  });
});

describe("unpriced foreign working buys", () => {
  it("reserves one 5% tranche instead of treating a GBP order with no FX as zero", () => {
    const budget = computePortfolioBudget({
      account: { cash: 100_000, netLiquidationUsd: 100_000 },
      positions: [],
      openOrders: [
        {
          buydySymbol: "VOD.LSE",
          side: "BUY",
          quantity: 100,
          limitPrice: 1250,
          currency: "GBP",
        },
      ],
      riskLimits: {},
    });
    assert.equal(budget.workingBuyUsd, 5_000);
  });
});

function holding({ price, stop, splits }) {
  const thesis = {
    payload: {
      status: "open",
      dcfQuality: "HIGH",
      upsidePct: 0.8,
      plannedStopLoss: stop,
      entryPrice: 100,
      entryAt: "2026-01-15T15:00:00.000Z",
    },
  };
  return {
    thesis,
    health: evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: price, currency: "USD" },
      company: {
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 0.8 },
          cashQuality: {
            quality: "HIGH",
            cashRoe: 0.2,
            cfoToNetIncome: 1.1,
            fcfConversion: 0.8,
          },
        },
        splitsDividends: splits || null,
      },
      thesis,
    }),
  };
}

describe("split stop adjustment", () => {
  it("halves the stop after a 2-for-1 dated after entry and does not rewrite the thesis", () => {
    const splits = { LastSplitFactor: "2/1", LastSplitDate: "2026-06-01" };
    assert.equal(splitPriceFactor(splits, "2026-01-15T15:00:00.000Z"), 0.5);
    const first = holding({ price: 60, stop: 100, splits });
    const second = holding({ price: 60, stop: 100, splits });
    assert.equal(first.health.action, "HOLD");
    assert.equal(second.health.action, "HOLD");
    assert.equal(first.thesis.payload.plannedStopLoss, 100);
    assert.equal(second.thesis.payload.plannedStopLoss, 100);
  });

  it("keeps the original stop on a 20% drop with no split date", () => {
    const dropped = holding({ price: 80, stop: 90 });
    assert.equal(dropped.health.action, "SELL");
    assert.ok(dropped.health.reasons.includes("stop_loss_breached"));
    assert.equal(splitPriceFactor({ LastSplitFactor: "2/1" }, "2026-01-15"), null);
  });

  it("keeps entry price and entry time when a later thesis update omits them", () => {
    const payload = thesisPayloadFromInput(
      { buydySymbol: "AAA.US", status: "open", oneLiner: "still open" },
      { entryPrice: 100, entryAt: "2026-01-15T15:00:00.000Z", plannedStopLoss: 90 }
    );
    assert.equal(payload.entryPrice, 100);
    assert.equal(payload.entryAt, "2026-01-15T15:00:00.000Z");
  });
});
