import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tradePlanInput } from "../../src/decisions/openMarket/buyOrder.js";
import { tradePlanGap } from "../../src/decisions/clampTradePlan.js";
import { scaleMinorQuoteCompany } from "../../src/decisions/portfolio/minorQuoteScale.js";
import { extractStoredCompanyPrice } from "../../src/decisions/portfolio/storedCompanyPrice.js";

/** N91.JSE as stored on 2026-12-17: valuation in rand, EODHD technicals in cents. */
function johannesburg(overrides = {}) {
  return {
    symbol: "N91.JSE",
    company: { currency: "ZAC" },
    technicals: { "50DayMA": 4169.6, "52WeekHigh": 5423.6, "52WeekLow": 2800, atr14: 122.67 },
    metrics: {
      valuationDCF: {
        quality: "HIGH",
        fairValue: 3.01,
        upsidePct: 0.5165,
        metadata: {
          currency: "USD",
          statementCurrency: "GBP",
          priceCurrency: "ZAR",
          priceUnit: "major",
          fxRate: 1.2753,
          quoteFxToUsd: 0.056575,
        },
      },
    },
    ...overrides,
  };
}

describe("technicals in cents beside a valuation in rand", () => {
  it("prices the name from the valuation, not 100 times too high", () => {
    const price = extractStoredCompanyPrice(johannesburg());
    assert.equal(price.limitPrice, 1.98);
    assert.ok(Math.abs(price.nativeLimitPrice - 35.08) < 0.05);
  });

  it("builds a trade plan", () => {
    const company = johannesburg();
    const price = extractStoredCompanyPrice(company);
    const input = tradePlanInput({ company, row: { symbol: "N91.JSE", type: "stock" }, ...price });
    assert.ok(Math.abs(input.atr14 - 0.0694) < 0.001);
    assert.equal(tradePlanGap(input), null);
  });

  it("scales once", () => {
    const once = scaleMinorQuoteCompany(johannesburg());
    assert.equal(scaleMinorQuoteCompany(once).technicals["50DayMA"], once.technicals["50DayMA"]);
  });

  it("leaves a listing quoted in the major unit alone", () => {
    const company = johannesburg({ company: { currency: "GBP" } });
    assert.equal(scaleMinorQuoteCompany(company), company);
  });
});
