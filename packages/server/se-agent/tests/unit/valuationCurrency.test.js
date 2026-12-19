import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateHoldingHealth } from "../../src/decisions/portfolioManager.js";
import { executeOpenMarketBuy } from "../../src/decisions/openMarketBuy.js";
import { buyGate } from "../../src/decisions/evaluateEntryDecision/buyGate.js";
import { unconvertedValuation } from "../../src/decisions/portfolio/valuationCurrency.js";

/** DNO.OL as stored on 2026-12-16: USD statements, NOK listing, valued in NOK. */
function dno({ used = "NOK", reported = "USD", upsidePct = -0.34, ...metrics } = {}) {
  return {
    symbol: "DNO.OL",
    listing: { currency: "NOK" },
    exchangeInfo: { currency: "NOK", fxToUsd: 0.1 },
    financials: { incomeStatement: { quarterly: [{ currency_symbol: reported }] } },
    metrics: {
      valuationDCF: {
        quality: "HIGH",
        fairValue: 13.2,
        quoteFairValue: 13.2,
        upsidePct,
        metadata: {
          currency: "NOK",
          statementCurrency: used,
          priceCurrency: "NOK",
          priceUnit: "major",
        },
      },
      ...metrics,
    },
  };
}

const holding = (company, payload = { plannedStopLoss: 1.6, upsidePct: 3.74 }) =>
  evaluateHoldingHealth({
    position: { symbol: "DNO.OL", quantity: 73 },
    company,
    thesis: { payload },
    now: new Date("2026-12-17T08:00:00Z"),
  });

describe("a valuation computed without a currency conversion", () => {
  it("is found from the stored currencies", () => {
    assert.deepEqual(unconvertedValuation(dno()), { used: "NOK", reported: "USD" });
    assert.equal(unconvertedValuation(dno({ used: "USD" })), null, "converted");
    assert.equal(unconvertedValuation(dno({ reported: "NOK" })), null, "same currency");
    assert.equal(unconvertedValuation(dno({ reported: null })), null, "unknown");
    assert.equal(unconvertedValuation(null), null);
  });

  it("flags a valuation in a minor unit, such as Tel Aviv agorot", () => {
    assert.deepEqual(unconvertedValuation(dno({ used: "ILA", reported: "ILS" })), {
      used: "ILA",
      reported: "ILS",
    });
  });

  // Prod 2026-12-17, PXT.TO: labels USD then CAD, amounts all USD. The valuation is right.
  it("does not block conflicting labels when the valuation was converted", () => {
    const pxt = dno({ used: "USD", reported: "USD", upsidePct: 1.8 });
    pxt.financials.incomeStatement.quarterly.push({ currency_symbol: "NOK" });
    assert.equal(unconvertedValuation(pxt), null);
    assert.equal(holding(pxt, { plannedStopLoss: 0.1 }).action, "HOLD");
  });

  it("holds when the scanner withheld the value for mixed currencies, but sells on other N/A", () => {
    const withheld = (reasonCode) =>
      dno({
        used: null,
        valuationDCF: { quality: "N/A", upsidePct: null, metadata: { reasonCode } },
      });
    assert.equal(holding(withheld("STATEMENT_CURRENCY_MIXED"), {}).action, "HOLD");
    assert.deepEqual(holding(withheld("MISSING_DATA"), {}).reasons, ["thesis_dcf_broken"]);
    const gate = buyGate({ candidate: withheld("STATEMENT_CURRENCY_MIXED") });
    assert.equal(gate.allowed, false);
  });

  it("does not sell a holding on the thesis, the hold floor, or a halved edge", () => {
    const out = holding(dno());
    assert.equal(out.action, "HOLD");
    assert.match(out.reasonText, /DCF ignored \(USD statements read as NOK\)/);
    assert.equal(out.upsidePct, null);
    const real = holding(dno({ reported: "NOK" }));
    assert.equal(real.action, "SELL");
    assert.deepEqual(real.reasons, [
      "thesis_dcf_broken",
      "upside_below_maintenance_floor",
      "entry_edge_halved",
    ]);
  });

  it("still sells at the stop and on broken cash quality", () => {
    assert.deepEqual(holding(dno(), { plannedStopLoss: 5 }).reasons, ["stop_loss_breached"]);
    assert.deepEqual(holding(dno({ CashROECurrent: -0.1 })).reasons, ["cash_quality_broken"]);
  });

  it("refuses a buy, with a reason that keeps the seat", async () => {
    const out = await executeOpenMarketBuy({
      row: {
        symbol: "DNO.OL",
        type: "stock",
        dcfQuality: "HIGH",
        signs: { ValuationDCF_Upside: 4 },
        decisionInputs: { isin: "NO0003921009" },
      },
      now: new Date("2026-12-17T09:00:00Z"),
      allowOrderPlacement: true,
      broker: {
        kind: "paper-local",
        placeOrder: async () => assert.fail("must not reach the broker"),
      },
      provider: { getCompanyDeepDive: async () => ({ companies: [dno({ upsidePct: 4 })] }) },
    });
    assert.equal(out.placed, false);
    assert.equal(out.reason, "dcf_currency_unconverted");
    assert.equal(out.reasons, undefined);
  });

  it("blocks the shared buy gate that every order path runs", () => {
    const cash = { cashQuality: { quality: "HIGH" } };
    const bad = buyGate({ candidate: dno({ upsidePct: 4, ...cash }) });
    assert.equal(bad.allowed, false);
    assert.ok(bad.reasons.includes("dcf_currency_unconverted"));
    const good = buyGate({ candidate: dno({ upsidePct: 4, used: "USD", ...cash }) });
    assert.equal(good.reasons.includes("dcf_currency_unconverted"), false);
  });
});

describe("a financial company without a DCF", () => {
  // 002736.SHE as the scanner will store it: no fair value or upside, only the listing price.
  // The 50-day average is above the price, so a stop checked on it would be missed.
  const broker = (extra = {}) => ({
    symbol: "002736.SHE",
    listing: { currency: "CNY", isin: "CNE100001WS9" },
    technicals: { "52WeekLow": 8.4, "52WeekHigh": 13.2, "50DayMA": 9.26 },
    metrics: {
      cashQuality: { quality: "HIGH", cashRoe: 0.2, cfoToNetIncome: 1.5, fcfConversion: 1 },
      valuationDCF: {
        quality: "N/A",
        fairValue: null,
        upsidePct: null,
        inputs: { currentPrice: 8.93 },
        metadata: {
          reasonCode: "DCF_NOT_APPLICABLE_FINANCIAL",
          currency: "USD",
          statementCurrency: "CNY",
          priceCurrency: "CNY",
          priceUnit: "major",
          fxRate: 0.15,
          quoteFxToUsd: 0.15,
          ...extra,
        },
      },
    },
  });
  const bought = { dcfQuality: "HIGH", upsidePct: 3.13, plannedStopLoss: 1.12 };

  it("is not sold for it, and the stored price is the listing price", () => {
    const out = holding(broker(), bought);
    assert.equal(out.action, "HOLD");
    assert.equal(out.limitPrice, 1.34);
    assert.equal(out.nativeLimitPrice, 8.93);
    assert.match(out.reasonText, /DCF withheld \(DCF_NOT_APPLICABLE_FINANCIAL\)/);
  });

  it("still sells at the stop and at the target, also with USD statements", () => {
    for (const company of [broker(), broker({ statementCurrency: "USD", fxRate: 1 })]) {
      assert.deepEqual(holding(company, { ...bought, plannedStopLoss: 1.36 }).reasons, [
        "stop_loss_breached",
      ]);
      assert.deepEqual(holding(company, { ...bought, plannedTakeProfit: 1.3 }).reasons, [
        "take_profit_reached",
      ]);
    }
  });

  it("is not bought, even from a seat that still carries the old valuation", async () => {
    assert.equal(buyGate({ candidate: broker() }).allowed, false);
    const out = await executeOpenMarketBuy({
      row: {
        symbol: "002736.SHE",
        type: "stock",
        dcfQuality: "HIGH",
        upsidePct: 3.13,
        signs: { ValuationDCF_Upside: 3.13 },
        decisionInputs: { isin: "CNE100001WS9" },
      },
      now: new Date("2026-12-17T03:00:00Z"),
      allowOrderPlacement: true,
      broker: {
        kind: "paper-local",
        placeOrder: async () => assert.fail("must not reach the broker"),
      },
      provider: { getCompanyDeepDive: async () => ({ companies: [broker()] }) },
    });
    assert.equal(out.placed, false);
    assert.equal(out.reason, "quality_bar");
    assert.deepEqual(out.reasons, ["dcf_quality_below_bar"]);
  });
});
