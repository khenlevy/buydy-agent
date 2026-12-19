import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buyCaseGate } from "../../src/decisions/buyCaseGate.js";
import { clearsBuyQualityBar } from "../../src/decisions/buyQualityBar.js";
import { buyGate } from "../../src/decisions/evaluateEntryDecision.js";
import { rowWithStoredBar } from "../../src/decisions/openMarket/buyOrder.js";
import { opportunityRowFromHeatmapCompany } from "../../src/decisions/screenOpenMarketBuys.js";
import { openMarketBuyPlan } from "../../src/decisions/openMarketBuy.js";
import { formatGateVerdicts } from "../../src/research/case/buyBarLines.js";
import { evidenceFromDeepDive } from "../../src/research/case/evidence/deepDiveEvidence.js";
import { researchStep } from "../../src/research/researchStep.js";

const NOW = new Date("2026-11-30T15:00:00.000Z");

function company(extra = {}) {
  return {
    symbol: "AAPL.US",
    dcfQuality: "HIGH",
    raw: {
      ValuationDCF_Upside: 0.6,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
    },
    ...extra,
  };
}

const highCash = {
  quality: "HIGH",
  cashRoe: 0.2,
  cfoToNetIncome: 1.1,
  fcfConversion: 0.8,
};

describe("open-market cash row", () => {
  it("copies a stored HIGH cashQuality object onto the buy row", () => {
    const row = opportunityRowFromHeatmapCompany(company({ cashQuality: { ...highCash } }));
    assert.equal(row.cashQuality.quality, "HIGH");
    assert.equal(clearsBuyQualityBar(row), true);
    const plan = openMarketBuyPlan([row], NOW);
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["AAPL.US"]
    );
  });

  it("labels three stored positive ratios HIGH when the object was not saved", () => {
    const row = opportunityRowFromHeatmapCompany(company());
    assert.equal(row.cashQuality.quality, "HIGH");
    assert.equal(row.cashQuality.reasonCode, null);
    assert.equal(clearsBuyQualityBar(row), true);
    const plan = openMarketBuyPlan([row], NOW);
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["AAPL.US"]
    );
  });

  it("keeps a missing ratio as N/A and a non-positive ratio as LOW", () => {
    const missing = opportunityRowFromHeatmapCompany(
      company({
        raw: {
          ValuationDCF_Upside: 0.6,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.1,
        },
      })
    );
    assert.equal(missing.cashQuality.quality, "N/A");
    assert.equal(clearsBuyQualityBar(missing), false);

    const low = opportunityRowFromHeatmapCompany(
      company({
        raw: {
          ValuationDCF_Upside: 0.6,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.1,
          FCFConversionCurrent: -0.1,
        },
      })
    );
    assert.equal(low.cashQuality.quality, "LOW");
    assert.equal(clearsBuyQualityBar(low), false);
  });

  it("omits FCF conversion for a bank", () => {
    const row = opportunityRowFromHeatmapCompany(
      company({ industry: "Banks - Regional" })
    );
    assert.equal(row.cashQuality.fcfConversion, null);
    assert.equal(row.cashQuality.quality, "N/A");
    assert.equal(clearsBuyQualityBar(row), false);
  });

  it("lets the entry gate use the same stored-ratio label", () => {
    const gate = buyGate({
      candidate: {
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 0.6 },
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.1,
          FCFConversionCurrent: 0.8,
        },
      },
    });
    assert.equal(gate.reasons.includes("buy_bar"), false);
  });

  it("does not promote a LOW cashQuality object", () => {
    const row = opportunityRowFromHeatmapCompany(
      company({ cashQuality: { ...highCash, quality: "LOW" } })
    );
    assert.equal(row.cashQuality.quality, "LOW");
    assert.equal(clearsBuyQualityBar(row), false);
  });
});

describe("stale deep dive step", () => {
  it("moves on after a deep dive that left the price source stale", () => {
    const observedAt = new Date(NOW.getTime() - 5 * 60 * 1000).toISOString();
    const step = researchStep(
      {
        symbol: "C1RH34.SA",
        status: "OPEN",
        completedOperations: ["deep_dive"],
        findings: {
          dcf: { value: 0.8, quality: "HIGH", sourceAsOf: "2026-11-01T00:00:00.000Z", observedAt },
        },
      },
      NOW
    );
    assert.equal(step.step, "filings");
    assert.notEqual(step.mandatory, "stale_price");
  });

  it("still asks for a deep dive when the stale case has not been read", () => {
    const step = researchStep(
      {
        symbol: "C1RH34.SA",
        status: "OPEN",
        completedOperations: ["deep_dive"],
        findings: {
          dcf: { value: 0.8, quality: "HIGH", sourceAsOf: "2026-11-01T00:00:00.000Z" },
        },
      },
      NOW
    );
    assert.equal(step.step, "deep_dive");
    assert.equal(step.mandatory, "stale_price");
  });

  it("treats semi-annual/annual cash statement dates as fresh while catching multi-year stale statements", () => {
    const asOfDec = new Date("2026-12-12T17:00:00.000Z");
    const semiAnnual = {
      dcf: { status: "OBSERVED", value: 1.39, quality: "HIGH", sourceAsOf: "2026-12-12T14:07:27.178Z" },
      ValuationDCF_Upside: { status: "OBSERVED", value: 1.39, sourceAsOf: "2026-12-12T14:07:27.178Z" },
      CashROECurrent: { status: "OBSERVED", value: 0.688 },
      CfoToNetIncomeCurrent: { status: "OBSERVED", value: 2.007 },
      FCFConversionCurrent: { status: "OBSERVED", value: 1.406 },
      cashQuality: {
        status: "OBSERVED",
        cashRoe: 0.688,
        cfoToNetIncome: 2.007,
        fcfConversion: 1.406,
        quality: "HIGH",
        sourceAsOf: "2026-06-30T00:00:00.000Z",
      },
    };
    assert.match(formatGateVerdicts(semiAnnual, asOfDec), /CASH_QUALITY_CHECK: PASS/);
    assert.equal(buyCaseGate("WAF.AU", semiAnnual, asOfDec).refuse, false);

    const multiYearStale = {
      ...semiAnnual,
      cashQuality: { ...semiAnnual.cashQuality, sourceAsOf: "2023-06-30T00:00:00.000Z" },
    };
    assert.match(formatGateVerdicts(multiYearStale, asOfDec), /Reason=STALE/);
    assert.equal(buyCaseGate("WAF.AU", multiYearStale, asOfDec).withheld, true);
  });

  it("derives HIGH cashQuality in deepDiveEvidence and rowWithStoredBar when metrics.cashQuality is not yet backfilled", () => {
    const dive = evidenceFromDeepDive({
      companies: [
        {
          symbol: "BFH.US",
          company: { sector: "Financial Services", industry: "Credit Services" },
          models: { dcf: { upsidePct: 1.28, quality: "HIGH", sourceAsOf: NOW.toISOString() } },
          metrics: {
            CashROECurrent: 0.631,
            CfoToNetIncomeCurrent: 4.084,
            FCFConversionCurrent: 4.048,
          },
        },
      ],
    });
    assert.equal(dive.findings.cashQuality.status, "OBSERVED");
    assert.equal(dive.findings.cashQuality.quality, "HIGH");

    const merged = rowWithStoredBar(
      { symbol: "BFH.US", type: "stock", dcfQuality: "HIGH", upsidePct: 1.28 },
      {
        industry: "Credit Services",
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 1.28 },
          CashROECurrent: 0.631,
          CfoToNetIncomeCurrent: 4.084,
          FCFConversionCurrent: 4.048,
        },
      }
    );
    assert.equal(clearsBuyQualityBar(merged), true);
  });

  it("refuses to serve days-old cached deep_dive when price-linked findings are stale, then reuses within 20m", async () => {
    const { shouldReuseEvidence } = await import("../../src/research/case/caseLifecycle.js");
    const staleFindings = {
      dcf: { status: "OBSERVED", value: 2.41, quality: "HIGH", sourceAsOf: "2026-11-01T00:00:00.000Z" },
    };
    assert.equal(
      shouldReuseEvidence(
        {
          operation: "deep_dive",
          state: "OBSERVED",
          fetchedAt: new Date(NOW.getTime() - 2 * 3600_000).toISOString(),
          findings: staleFindings,
        },
        NOW
      ),
      false
    );
    assert.equal(
      shouldReuseEvidence(
        {
          operation: "deep_dive",
          state: "OBSERVED",
          fetchedAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
          findings: staleFindings,
        },
        NOW
      ),
      true
    );
  });
});
