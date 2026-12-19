import test from "node:test";
import assert from "node:assert/strict";
import { extractStoredCompanyPrice } from "../../src/decisions/portfolio/storedCompanyPrice.js";
import { evaluateHoldingHealth } from "../../src/decisions/portfolio/holdingHealth.js";
import { resolveBuyDecisionInputs } from "../../src/decisions/buyDecisionInputs.js";

// EUR listing reporting in DKK. 1 DKK = 0.15 USD, 1 EUR = 1.10 USD.
// Fair 1100 DKK = 165 USD = 150 EUR. Stored upside 50% → price 100 EUR = 110 USD.
function crossCompany(extraMeta = {}, extraDcf = {}) {
  return {
    listing: { currency: "EUR" },
    company: { marketCapLocal: 1_000_000_000 },
    technicals: { "52WeekLow": 80, "52WeekHigh": 130, "50DayMA": 100 },
    metrics: {
      valuationDCF: {
        fairValue: 165,
        upsidePct: 0.5,
        originalFairValue: 1100,
        quality: "HIGH",
        metadata: {
          currency: "USD",
          statementCurrency: "DKK",
          sourceCurrency: "DKK",
          priceCurrency: "EUR",
          priceUnit: "major",
          fxRate: 0.15,
          ...extraMeta,
        },
        ...extraDcf,
      },
    },
  };
}

test("cross-currency listing uses the listing's own rate and fair value", () => {
  const p = extractStoredCompanyPrice(crossCompany({ quoteFxToUsd: 1.1 }, { quoteFairValue: 150 }));
  assert.equal(p.priceCurrency, "EUR");
  assert.equal(p.fxToUsd, 1.1);
  assert.equal(p.nativeFairValue, 150);
  assert.equal(p.limitPrice, 110);
  assert.equal(p.nativeLimitPrice, 100);
});

test("cross-currency row without quoteFxToUsd is refused, not priced with the DKK rate", () => {
  const p = extractStoredCompanyPrice(crossCompany());
  assert.equal(p.limitPrice, null);
  assert.equal(p.nativeLimitPrice, null);
  assert.equal(p.nativeFairValue, null);
  assert.equal(p.fxToUsd, null);
});

test("same-currency foreign listing uses the exchange USD rate", () => {
  const company = {
    listing: { currency: "CAD" },
    exchangeInfo: { currency: "CAD", fxToUsd: 0.7 },
    technicals: { "52WeekLow": 25, "52WeekHigh": 50, "50DayMA": 39 },
    metrics: {
      valuationDCF: {
        fairValue: 79.7,
        upsidePct: 1.5,
        quoteFairValue: 79.7,
        metadata: {
          currency: "CAD",
          statementCurrency: "CAD",
          priceCurrency: "CAD",
        },
      },
    },
  };
  const priced = extractStoredCompanyPrice(company);
  assert.equal(priced.priceCurrency, "CAD");
  assert.equal(priced.fxToUsd, 0.7);
  assert.equal(priced.nativeLimitPrice, 31.88);
  assert.equal(priced.limitPrice, 22.32);
  const missing = extractStoredCompanyPrice({
    ...company,
    exchangeInfo: { currency: "CAD" },
  });
  assert.equal(missing.limitPrice, null);
  assert.equal(missing.nativeLimitPrice, null);
});

test("buy inputs convert a EUR cap with the EUR rate, and refuse the DKK rate", () => {
  assert.equal(resolveBuyDecisionInputs(crossCompany({ quoteFxToUsd: 1.1 })).marketCapUsd, 1.1e9);
  assert.equal(resolveBuyDecisionInputs(crossCompany()).marketCapUsd, null);
});

// Prod 2026-12-17, PXT.TO: USD statements on a CAD listing. The order price was the 50-day
// average (23.905 CAD) while the stored price was 18.88 CAD.
const usdStatementCad = (meta = {}, technicals = {}) =>
  extractStoredCompanyPrice({
    listing: { currency: "CAD" },
    technicals: { "52WeekLow": 16.0754, "52WeekHigh": 29.8352, "50DayMA": 23.905, ...technicals },
    metrics: {
      valuationDCF: {
        fairValue: 36.6,
        upsidePct: 1.8,
        metadata: {
          currency: "USD",
          statementCurrency: "USD",
          priceCurrency: "CAD",
          fxRate: 1,
          quoteFxToUsd: 0.692156,
          ...meta,
        },
      },
    },
  });

test("USD statements: the order price is the stored price in the listing currency", () => {
  const p = usdStatementCad();
  assert.equal(p.limitPrice, 13.07);
  assert.equal(p.nativeLimitPrice, 18.8851); // 36.6 / 2.8 / 0.692156
});

test("USD statements: the 50-day average stands in with no quote rate or outside the band", () => {
  assert.equal(usdStatementCad({ quoteFxToUsd: null }).nativeLimitPrice, 23.905);
  assert.equal(usdStatementCad({ quoteFxToUsd: 0.00692156 }).nativeLimitPrice, 23.905);
});

test("a foreign exit with no stored price uses the broker mark in the listing currency", () => {
  const health = evaluateHoldingHealth({
    position: {
      buydySymbol: "081660.KO",
      quantity: 5,
      currency: "KRW",
      marketPrice: 21.77,
      nativeMarketPrice: 29150,
    },
    company: {
      listing: { currency: "KRW" },
      metrics: { valuationDCF: { quality: "N/A", metadata: { priceCurrency: "KRW" } } },
    },
  });
  assert.equal(health.action, "SELL");
  assert.equal(health.nativeLimitPrice, 29150);
});
